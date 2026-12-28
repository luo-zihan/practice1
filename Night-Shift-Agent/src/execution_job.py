"""Bounded Windows Job ownership for the fictional worker tests."""
import _winapi
from contextlib import ExitStack, nullcontext
import ctypes
import os
from pathlib import Path
import subprocess
import sys
import time

from ctypes import wintypes as W
import ctypes as C

class BasicLimits(C.Structure):
    _fields_ = [("process_time", C.c_int64), ("job_time", C.c_int64),
                ("flags", W.DWORD), ("min_ws", C.c_size_t), ("max_ws", C.c_size_t),
                ("active", W.DWORD), ("affinity", C.c_size_t),
                ("priority", W.DWORD), ("schedule", W.DWORD)]


class ExtendedLimits(C.Structure):
    _fields_ = [("basic", BasicLimits), ("io", C.c_uint64 * 6), ("memory", C.c_size_t * 4)]


class Accounting(C.Structure):
    _fields_ = [("times", C.c_int64 * 4), ("page_faults", W.DWORD),
                ("total", W.DWORD), ("active", W.DWORD), ("terminated", W.DWORD)]


def job_api():
    kernel = C.WinDLL("kernel32.dll", use_last_error=True, winmode=0x800)
    signatures = {
        "CreateJobObjectW": ([C.c_void_p, W.LPCWSTR], W.HANDLE),
        "SetInformationJobObject": ([W.HANDLE, C.c_int, C.c_void_p, W.DWORD], W.BOOL),
        "QueryInformationJobObject": ([W.HANDLE, C.c_int, C.c_void_p, W.DWORD, C.c_void_p], W.BOOL),
        "AssignProcessToJobObject": ([W.HANDLE, W.HANDLE], W.BOOL),
        "TerminateJobObject": ([W.HANDLE, W.UINT], W.BOOL),
        "ResumeThread": ([W.HANDLE], W.DWORD),
        "GetSystemDirectoryW": ([W.LPWSTR, W.UINT], W.UINT),
    }
    for name, (args, result) in signatures.items():
        function = getattr(kernel, name)
        function.argtypes, function.restype = args, result
    return kernel


class Job:
    def __init__(self):
        self.api = job_api()
        self.last_start_exit = None
        self.handle = self.api.CreateJobObjectW(None, None)
        if not self.handle:
            raise ctypes.WinError(ctypes.get_last_error())
        self.handles = ExitStack()
        self.handles.callback(_winapi.CloseHandle, self.handle)
        limits = ExtendedLimits()
        limits.basic.flags = 0x2000
        if not self.api.SetInformationJobObject(
            self.handle, 9, ctypes.byref(limits), ctypes.sizeof(limits)
        ):
            self.handles.close()
            raise ctypes.WinError(ctypes.get_last_error())

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        try:
            if self.counts()["active"]:
                self.stop(5)
        finally:
            self.handles.close()

    def start(self, executable, arguments, directory, before_resume=None, launch_guard=None):
        self.last_start_exit = None
        system = ctypes.create_unicode_buffer(32768)
        if not 0 < self.api.GetSystemDirectoryW(system, len(system)) < len(system):
            raise RuntimeError("System directory unavailable")
        environment = {
            "SYSTEMROOT": str(Path(system.value).parent),
            "WINDIR": str(Path(system.value).parent),
            "PATH": system.value,
            "TEMP": str(directory),
            "TMP": str(directory),
        }
        command = subprocess.list2cmdline([str(executable), "-I", "-B", *arguments])
        process, thread, _, _ = _winapi.CreateProcess(
            str(executable), command, None, None, False, 0x08000004,
            environment, str(directory), subprocess.STARTUPINFO(),
        )
        self.handles.callback(_winapi.CloseHandle, process)
        try:
            if not self.api.AssignProcessToJobObject(self.handle, process):
                raise RuntimeError("Job assignment failed before resume")
            if before_resume is not None:
                before_resume()
            # Hold the same authorization writer lock through ResumeThread.
            # If committing the permit then fails, fail closed on the whole Job.
            with launch_guard() if launch_guard else nullcontext():
                if self.api.ResumeThread(thread) != 1:
                    raise RuntimeError("Initial thread resume failed")
        except BaseException:
            if exit_code(process) is None:
                _winapi.TerminateProcess(process, 91)
            self.last_start_exit=wait_exit(process, 5)
            self.stop(5)
            raise
        finally:
            _winapi.CloseHandle(thread)
        return process

    def counts(self):
        info = Accounting()
        if not self.api.QueryInformationJobObject(
            self.handle, 1, ctypes.byref(info), ctypes.sizeof(info), None
        ):
            raise ctypes.WinError(ctypes.get_last_error())
        return {"active": info.active, "total": info.total}

    def wait_empty(self, seconds):
        return until(lambda: empty_counts(self), seconds)

    def stop(self, seconds):
        if self.counts()["active"] and not self.api.TerminateJobObject(self.handle, 90):
            raise ctypes.WinError(ctypes.get_last_error())
        return self.wait_empty(seconds)


def empty_counts(job):
    counts = job.counts()
    return counts if counts["active"] == 0 else None


def until(observe, seconds):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        value = observe()
        if value is not None:
            return value
        time.sleep(0.015)
    raise TimeoutError("Bounded condition expired")


# NSA-IQA-04: upper bound for the Job accounting to retire an exited primary process.
SETTLE_SECONDS = 2.0


def settled_active(job, seconds=SETTLE_SECONDS):
    """Active process count of a Job whose primary process has already exited.

    Windows can signal the process handle before the Job accounting retires the
    process, so one immediate sample may still read 1. Poll for at most
    ``seconds``: return 0 as soon as an empty Job is observed; return the last
    positive count at the deadline (a live descendant keeps the Job non-empty);
    return None when the Job cannot be queried. Callers must treat anything other
    than 0 as unconfirmed. Nothing here terminates or ignores a live process.
    """
    deadline = time.monotonic() + seconds
    while True:
        try:
            active = job.counts()["active"]
        except OSError:
            return None
        if type(active) is not int:
            return None
        if active == 0 or time.monotonic() >= deadline:
            return active
        time.sleep(0.015)


def exit_code(handle):
    if _winapi.WaitForSingleObject(handle, 0) == 0:
        return _winapi.GetExitCodeProcess(handle)
    return None


def wait_exit(handle, seconds):
    return until(lambda: exit_code(handle), seconds)
