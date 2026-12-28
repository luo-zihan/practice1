"""
Regression tests for DesktopPetPython/main.py.

These are plain assertion-based tests (no pytest dependency) so they can run
in minimal environments. On a machine without a real display (e.g. CI, or
this project's sandbox), run with:

    QT_QPA_PLATFORM=offscreen python test_desktop_pet.py

On a normal Windows desktop you can drop the QT_QPA_PLATFORM override and it
will just briefly create/destroy real (invisible, never shown to the user
beyond test assertions) widgets.

Covers:
- Asset loading / window flags / two-layer (Body + Tail) setup (P2.1/P2.2/P3.3).
- Display size scaling + persistence, shared uniformly by both layers (P2.2/P3.3).
- Click-vs-drag detection and the click-jump animation (P3.1):
    * a click (movement <= 5px) triggers exactly one jump
    * a drag (movement > 5px) never triggers the jump
    * a second click while animating does not stack a new animation
    * after the jump finishes, the window is back at the exact original
      position and pet_position.json is untouched by the jump itself
    * blink still plays correctly, including while a jump is in progress
    * Body and Tail stay aligned (same geometry) throughout a jump
- Tail-wag rotation (P3.3, replaces the old whole-window idle sway):
    * rotating the tail never changes the window/label size
    * the tail root pivot coordinate never changes while wagging
    * the Body layer's pixmap is untouched by tail rotation
    * blinking does not reset the tail's current wag angle
    * Body and Tail stay aligned (same geometry) throughout a drag
- Dual-layer blink asset naming/loading fix (latest request):
    * body idle/blink1/blink2 load Body layer.png / Blink_01_Body.png /
      Blink_02_Body.png (not the old tail-included Blink_01/02.png)
    * a missing Blink_01_Body.png/Blink_02_Body.png fails fast at startup
      with a clear error and never silently falls back to the old files
    * a body frame that still contains tail-shaped opaque pixels is
      rejected at startup (ValueError)
    * each body frame's tail-visible region is completely transparent
    * blink only ever updates body_label, never tail_label -- including
      while the tail is mid-wag, so no duplicate/second tail can appear

These tests intentionally do NOT depend on the real assets/ folder's art
files -- as of this fix, the real assets/ folder does not yet contain the
new Blink_01_Body.png/Blink_02_Body.png files (that is expected: the app is
supposed to fail fast until the user supplies them). All tests instead run
against a synthetic fixture asset set built in a temp directory (see
_build_fixture_assets below), with main.ASSETS_DIR monkeypatched to point
at it. The real assets/ folder is never read from or written to by these
tests.
"""

import os
import shutil
import sys
import json
import tempfile

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")

from PySide6.QtCore import (
    Qt,
    QPoint,
    QPointF,
    QEvent,
    QEventLoop,
    QTimer,
    QAbstractAnimation,
)
from PySide6.QtGui import QMouseEvent, QPainter, QColor
from PySide6.QtWidgets import QApplication

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import main as pet_main


def _make_mouse_event(evtype, global_pos, button=Qt.MouseButton.LeftButton, buttons=None):
    if buttons is None:
        buttons = button if evtype != QEvent.Type.MouseButtonRelease else Qt.MouseButton.NoButton
    pos = QPointF(global_pos)
    return QMouseEvent(evtype, pos, QPointF(global_pos), button, buttons, Qt.KeyboardModifier.NoModifier)


def _run_event_loop(ms):
    loop = QEventLoop()
    QTimer.singleShot(ms, loop.quit)
    loop.exec()


# ----------------------------------------------------------------------
# Synthetic fixture assets
#
# Same 1254x1254 canvas size as the real production art (so the hardcoded
# TAIL_ROOT_SOURCE pivot stays a valid in-bounds coordinate). The tail is
# painted entirely inside a small corner box that never overlaps the body
# silhouette box below, so the tail's "visible" sliver (tail opaque AND body
# NOT already opaque there) is simply the tail's whole painted shape -- this
# keeps the contamination-check fixtures easy to reason about.
# ----------------------------------------------------------------------
_FIXTURE_CANVAS_SIZE = (1254, 1254)
_TAIL_BOX = (0, 0, 150, 150)          # x0, y0, x1, y1 -- where the tail is painted
_BODY_BOX = (200, 200, 1100, 1200)    # x0, y0, x1, y1 -- where the body is painted
_TAIL_COLOR = QColor(80, 60, 40, 255)
_BODY_COLOR = QColor(200, 150, 100, 255)

_shared_fixture_dir = None


def _make_canvas():
    pm = pet_main.QPixmap(*_FIXTURE_CANVAS_SIZE)
    pm.fill(Qt.GlobalColor.transparent)
    return pm


def _paint_box(pixmap, box, color):
    x0, y0, x1, y1 = box
    painter = QPainter(pixmap)
    painter.fillRect(x0, y0, x1 - x0, y1 - y0, color)
    painter.end()


def _build_fixture_assets(dir_path, contaminate_blink1=False, omit_files=()):
    """Write a synthetic Body layer.png / Blink_01_Body.png /
    Blink_02_Body.png / Tail layer.png set into dir_path. If contaminate_blink1
    is True, Blink_01_Body.png also gets the tail painted into it (simulating
    a body frame that still has the tail baked in). Files named in
    omit_files are skipped entirely (simulating a missing new asset)."""
    body = _make_canvas()
    _paint_box(body, _BODY_BOX, _BODY_COLOR)

    tail = _make_canvas()
    _paint_box(tail, _TAIL_BOX, _TAIL_COLOR)

    blink1 = _make_canvas()
    _paint_box(blink1, _BODY_BOX, _BODY_COLOR)
    if contaminate_blink1:
        _paint_box(blink1, _TAIL_BOX, _TAIL_COLOR)

    blink2 = _make_canvas()
    _paint_box(blink2, _BODY_BOX, _BODY_COLOR)

    files = {
        "Body layer.png": body,
        "Blink_01_Body.png": blink1,
        "Blink_02_Body.png": blink2,
        "Tail layer.png": tail,
    }
    for filename, pixmap in files.items():
        if filename in omit_files:
            continue
        pixmap.save(os.path.join(dir_path, filename))


def _get_shared_fixture_dir():
    """A clean (non-contaminated, complete) fixture asset set, reused by
    every test that just needs a normally-working pet."""
    global _shared_fixture_dir
    if _shared_fixture_dir is None:
        _shared_fixture_dir = tempfile.mkdtemp(prefix="desktoppet_test_assets_")
        _build_fixture_assets(_shared_fixture_dir)
    return _shared_fixture_dir


def _fresh_pet():
    if os.path.isfile(pet_main.CONFIG_PATH):
        os.remove(pet_main.CONFIG_PATH)
    pet_main.ASSETS_DIR = _get_shared_fixture_dir()
    pet = pet_main.DesktopPet()
    return pet


def test_assets_and_window_flags():
    pet = _fresh_pet()
    for key, pix in pet.body_pixmaps.items():
        assert not pix.isNull(), f"body '{key}' pixmap failed to load"
    assert not pet._tail_scaled_pixmap.isNull(), "tail pixmap failed to load"

    flags = pet.windowFlags()
    assert flags & Qt.WindowType.FramelessWindowHint
    assert flags & Qt.WindowType.WindowStaysOnTopHint
    assert flags & Qt.WindowType.Tool
    assert pet.testAttribute(Qt.WidgetAttribute.WA_TranslucentBackground)

    if os.path.isfile(pet_main.CONFIG_PATH):
        os.remove(pet_main.CONFIG_PATH)
    print("PASS: body+tail assets load, window is frameless/topmost/tool/translucent")


def test_two_layers_same_fixed_canvas():
    pet = _fresh_pet()
    window_size = (pet.width(), pet.height())
    body_size = (pet.body_label.width(), pet.body_label.height())
    tail_size = (pet.tail_label.width(), pet.tail_label.height())

    assert window_size == body_size == tail_size
    assert pet.body_label.pos().toTuple() == (0, 0)
    assert pet.tail_label.pos().toTuple() == (0, 0)

    pet._start_blink_sequence()
    seq = [pet._current_frame]
    while pet._blink_queue:
        pet._advance_blink()
        seq.append(pet._current_frame)
        assert (pet.width(), pet.height()) == window_size, "window resized during blink"
        assert (pet.body_label.width(), pet.body_label.height()) == body_size
        assert (pet.tail_label.width(), pet.tail_label.height()) == tail_size

    assert seq == ["blink1", "blink2", "blink1", "idle"], seq

    if os.path.isfile(pet_main.CONFIG_PATH):
        os.remove(pet_main.CONFIG_PATH)
    print("PASS: body/tail layers share one fixed canvas; blink order correct; sizes constant")


def test_size_and_position_persistence():
    pet = _fresh_pet()
    assert pet.current_height == pet_main.DEFAULT_HEIGHT

    pet._change_size(delta=pet_main.HEIGHT_STEP)
    assert pet.current_height == pet_main.DEFAULT_HEIGHT + pet_main.HEIGHT_STEP

    # resizing must scale Body and Tail by the identical factor (same canvas size)
    assert pet.body_label.size().toTuple() == pet.tail_label.size().toTuple()

    pet.move(77, 88)
    pet._save_state()
    with open(pet_main.CONFIG_PATH) as f:
        data = json.load(f)
    assert data == {"x": 77, "y": 88, "height": pet.current_height}, data

    pet2 = pet_main.DesktopPet()
    assert pet2.pos().x() == 77 and pet2.pos().y() == 88
    assert pet2.current_height == pet.current_height

    os.remove(pet_main.CONFIG_PATH)
    print("PASS: size + position saved and restored correctly; both layers scale together")


def test_click_triggers_single_jump_and_returns_exactly():
    pet = _fresh_pet()
    pet.show()

    base_pos = pet.pos()
    p = QPoint(base_pos.x() + 10, base_pos.y() + 10)

    assert pet._jump_group.state() != QAbstractAnimation.State.Running

    pet.mousePressEvent(_make_mouse_event(QEvent.Type.MouseButtonPress, p))
    pet.mouseMoveEvent(_make_mouse_event(QEvent.Type.MouseMove, p + QPoint(2, 1), buttons=Qt.MouseButton.LeftButton))
    pet.mouseReleaseEvent(_make_mouse_event(QEvent.Type.MouseButtonRelease, p + QPoint(2, 1)))

    assert pet._jump_group.state() == QAbstractAnimation.State.Running, "click did not trigger the jump"

    # requirement: a second click mid-animation must not stack a new one
    first_base = pet._jump_base_pos
    pet.mousePressEvent(_make_mouse_event(QEvent.Type.MouseButtonPress, p))
    pet.mouseReleaseEvent(_make_mouse_event(QEvent.Type.MouseButtonRelease, p))
    assert pet._jump_base_pos == first_base, "second click restarted/stacked the animation"

    # Body and Tail must stay aligned throughout the jump
    _run_event_loop(80)
    assert pet.body_label.pos() == pet.tail_label.pos() == QPoint(0, 0)
    assert pet.body_label.size() == pet.tail_label.size()

    _run_event_loop(400)  # let the ~250ms animation finish

    assert pet._jump_group.state() != QAbstractAnimation.State.Running
    assert pet.pos() == base_pos, f"expected exact return to {base_pos}, got {pet.pos()}"
    assert abs(pet._current_scale - 1.0) < 1e-6
    assert not os.path.isfile(pet_main.CONFIG_PATH), "jump must not write pet_position.json by itself"

    if os.path.isfile(pet_main.CONFIG_PATH):
        os.remove(pet_main.CONFIG_PATH)
    print("PASS: click triggers exactly one jump, no stacking, exact return, no autosave, layers stay aligned")


def test_drag_does_not_trigger_jump_and_layers_stay_aligned():
    pet = _fresh_pet()
    pet.show()

    base_pos = pet.pos()
    p = QPoint(base_pos.x() + 10, base_pos.y() + 10)

    pet.mousePressEvent(_make_mouse_event(QEvent.Type.MouseButtonPress, p))
    pet.mouseMoveEvent(_make_mouse_event(QEvent.Type.MouseMove, p + QPoint(30, 0), buttons=Qt.MouseButton.LeftButton))
    pet.mouseReleaseEvent(_make_mouse_event(QEvent.Type.MouseButtonRelease, p + QPoint(30, 0)))

    assert pet._jump_group.state() != QAbstractAnimation.State.Running, "drag incorrectly triggered the jump"
    assert pet.pos() != base_pos, "drag should have actually moved the window"

    # both layers are children of the window, so they move together implicitly;
    # verify their relative geometry inside the window never changed
    assert pet.body_label.pos().toTuple() == (0, 0)
    assert pet.tail_label.pos().toTuple() == (0, 0)
    assert pet.body_label.size() == pet.tail_label.size()

    if os.path.isfile(pet_main.CONFIG_PATH):
        os.remove(pet_main.CONFIG_PATH)
    print("PASS: drag (movement > 5px) never triggers the jump; body/tail stay aligned while dragging")


def test_blink_plays_during_jump():
    pet = _fresh_pet()
    pet.show()

    base_pos = pet.pos()
    p = QPoint(base_pos.x() + 10, base_pos.y() + 10)

    pet.mousePressEvent(_make_mouse_event(QEvent.Type.MouseButtonPress, p))
    pet.mouseReleaseEvent(_make_mouse_event(QEvent.Type.MouseButtonRelease, p))
    assert pet._jump_group.state() == QAbstractAnimation.State.Running

    pet._start_blink_sequence()
    seq = [pet._current_frame]
    while pet._blink_queue:
        pet._advance_blink()
        seq.append(pet._current_frame)
    assert seq == ["blink1", "blink2", "blink1", "idle"], seq
    assert pet.body_pixmaps["idle"].size() == pet.body_pixmaps["blink1"].size() == pet.body_pixmaps["blink2"].size()

    _run_event_loop(400)
    assert pet.pos() == base_pos

    if os.path.isfile(pet_main.CONFIG_PATH):
        os.remove(pet_main.CONFIG_PATH)
    print("PASS: blink plays correctly during a jump, and position is still restored afterward")


def test_tail_rotation_does_not_resize_anything():
    pet = _fresh_pet()
    pet.show()

    window_size = (pet.width(), pet.height())
    tail_pixmap_size = pet.tail_label.pixmap().size().toTuple()

    for angle in (0.0, pet_main.TAIL_ANGLE_LEFT, pet_main.TAIL_ANGLE_RIGHT, -2.5, 3.7, 0.0):
        pet._on_tail_angle_changed(angle)
        assert (pet.width(), pet.height()) == window_size, "window resized during tail rotation"
        assert pet.tail_label.pixmap().size().toTuple() == tail_pixmap_size, "tail pixmap canvas size changed"

    if os.path.isfile(pet_main.CONFIG_PATH):
        os.remove(pet_main.CONFIG_PATH)
    print("PASS: rotating the tail never changes the window or tail canvas size")


def test_tail_root_anchor_never_drifts():
    pet = _fresh_pet()
    pet.show()

    root_before = pet._tail_root_display
    for angle in (pet_main.TAIL_ANGLE_LEFT, pet_main.TAIL_ANGLE_RIGHT, 0.0, -1.0, 1.0):
        pet._on_tail_angle_changed(angle)
        assert pet._tail_root_display == root_before, "tail root pivot drifted while rotating"

    # it also should not move due to a blink
    pet._start_blink_sequence()
    while pet._blink_queue:
        pet._advance_blink()
    assert pet._tail_root_display == root_before, "tail root pivot drifted after a blink"

    if os.path.isfile(pet_main.CONFIG_PATH):
        os.remove(pet_main.CONFIG_PATH)
    print("PASS: tail root pivot coordinate stays fixed through rotation and blinking")


def test_body_layer_unaffected_by_tail_rotation():
    pet = _fresh_pet()
    pet.show()

    body_key_before = pet.body_label.pixmap().cacheKey()
    for angle in (pet_main.TAIL_ANGLE_LEFT, pet_main.TAIL_ANGLE_RIGHT, 0.0):
        pet._on_tail_angle_changed(angle)
        assert pet.body_label.pixmap().cacheKey() == body_key_before, "body layer changed due to tail rotation"

    if os.path.isfile(pet_main.CONFIG_PATH):
        os.remove(pet_main.CONFIG_PATH)
    print("PASS: the Body layer never changes while the Tail rotates")


def test_blink_does_not_reset_tail_angle():
    pet = _fresh_pet()
    pet.show()

    pet._on_tail_angle_changed(pet_main.TAIL_ANGLE_RIGHT)
    assert pet._tail_angle == pet_main.TAIL_ANGLE_RIGHT

    pet._start_blink_sequence()
    seq = [pet._current_frame]
    while pet._blink_queue:
        pet._advance_blink()
        seq.append(pet._current_frame)
        assert pet._tail_angle == pet_main.TAIL_ANGLE_RIGHT, "blink changed the tail angle"

    assert seq == ["blink1", "blink2", "blink1", "idle"], seq

    if os.path.isfile(pet_main.CONFIG_PATH):
        os.remove(pet_main.CONFIG_PATH)
    print("PASS: blinking never resets or otherwise touches the current tail-wag angle")


def test_missing_new_blink_asset_fails_fast_no_fallback():
    """Requirement 8: if Blink_02_Body.png is missing, startup must raise a
    clear error and must NOT silently fall back to an old tail-included
    Blink_02.png even if one happens to exist alongside it."""
    fixture_dir = tempfile.mkdtemp(prefix="desktoppet_test_missing_")
    try:
        _build_fixture_assets(fixture_dir, omit_files={"Blink_02_Body.png"})

        # plant a legacy tail-included file under the OLD name to prove it's
        # never used as a fallback
        legacy = _make_canvas()
        _paint_box(legacy, _BODY_BOX, _BODY_COLOR)
        _paint_box(legacy, _TAIL_BOX, _TAIL_COLOR)
        legacy.save(os.path.join(fixture_dir, "Blink_02.png"))

        if os.path.isfile(pet_main.CONFIG_PATH):
            os.remove(pet_main.CONFIG_PATH)
        pet_main.ASSETS_DIR = fixture_dir

        raised = None
        try:
            pet_main.DesktopPet()
        except FileNotFoundError as exc:
            raised = exc
        assert raised is not None, "expected FileNotFoundError when Blink_02_Body.png is missing"
        assert "Blink_02_Body.png" in str(raised), str(raised)
    finally:
        pet_main.ASSETS_DIR = _get_shared_fixture_dir()
        shutil.rmtree(fixture_dir, ignore_errors=True)
        if os.path.isfile(pet_main.CONFIG_PATH):
            os.remove(pet_main.CONFIG_PATH)

    print("PASS: missing Blink_02_Body.png fails fast at startup; never falls back to legacy Blink_02.png")


def test_body_frame_with_tail_pixels_is_rejected():
    """Requirement 4: a body frame that still has tail-shaped opaque pixels
    (checked against Tail layer.png's own visible silhouette, not its
    rectangular bbox) must be rejected at startup."""
    fixture_dir = tempfile.mkdtemp(prefix="desktoppet_test_contam_")
    try:
        _build_fixture_assets(fixture_dir, contaminate_blink1=True)

        if os.path.isfile(pet_main.CONFIG_PATH):
            os.remove(pet_main.CONFIG_PATH)
        pet_main.ASSETS_DIR = fixture_dir

        raised = None
        try:
            pet_main.DesktopPet()
        except ValueError as exc:
            raised = exc
        assert raised is not None, "expected ValueError for a blink frame that still has tail pixels"
        assert "blink1" in str(raised) or "Blink_01_Body.png" in str(raised), str(raised)
    finally:
        pet_main.ASSETS_DIR = _get_shared_fixture_dir()
        shutil.rmtree(fixture_dir, ignore_errors=True)
        if os.path.isfile(pet_main.CONFIG_PATH):
            os.remove(pet_main.CONFIG_PATH)

    print("PASS: a body frame that still contains tail-shaped pixels is rejected at startup")


def test_body_frames_tail_region_fully_transparent():
    """Requirement 10: confirm each body frame's tail region is completely
    transparent, sampled against the tail's own visible silhouette."""
    pet = _fresh_pet()

    visible_tail_indices, w, h = pet_main.compute_visible_tail_mask(
        pet._tail_source_pixmap, pet._body_source_pixmaps["idle"]
    )
    assert visible_tail_indices, "fixture tail must have a non-empty visible silhouette to test against"

    for key, pix in pet._body_source_pixmaps.items():
        contaminated, total, fraction = pet_main.find_tail_contamination(pix, visible_tail_indices)
        assert fraction <= pet_main.TAIL_CONTAMINATION_MAX_FRACTION, (
            f"body frame '{key}' has non-transparent pixels in the tail's visible region "
            f"({contaminated}/{total})"
        )

    if os.path.isfile(pet_main.CONFIG_PATH):
        os.remove(pet_main.CONFIG_PATH)
    print("PASS: each body frame's (idle/blink1/blink2) tail-visible region is completely transparent")


def test_blink_only_updates_body_label_never_tail_label():
    """Requirement 6: blink must only switch body_label; tail_label must
    never be touched by it."""
    pet = _fresh_pet()
    pet.show()

    tail_key_before = pet.tail_label.pixmap().cacheKey()
    pet._start_blink_sequence()
    seq = [pet._current_frame]
    while pet._blink_queue:
        pet._advance_blink()
        seq.append(pet._current_frame)
        assert pet.tail_label.pixmap().cacheKey() == tail_key_before, "blink touched tail_label"

    assert seq == ["blink1", "blink2", "blink1", "idle"], seq

    if os.path.isfile(pet_main.CONFIG_PATH):
        os.remove(pet_main.CONFIG_PATH)
    print("PASS: blink only ever updates body_label; tail_label pixmap is untouched")


def test_no_duplicate_tail_when_blinking_during_tail_wag():
    """Requirement 7: blinking while the tail is mid-wag must not cause a
    second/duplicate static tail to appear -- tail_label must stay exactly
    as-is (still only driven by the wag animation), never altered by blink."""
    pet = _fresh_pet()
    pet.show()

    pet._on_tail_angle_changed(pet_main.TAIL_ANGLE_RIGHT)
    tail_key_during_wag = pet.tail_label.pixmap().cacheKey()

    pet._start_blink_sequence()
    while pet._blink_queue:
        pet._advance_blink()
        assert pet.tail_label.pixmap().cacheKey() == tail_key_during_wag, (
            "tail_label changed during blink while mid-wag -- risk of a duplicate tail"
        )

    if os.path.isfile(pet_main.CONFIG_PATH):
        os.remove(pet_main.CONFIG_PATH)
    print("PASS: blinking mid-wag never alters tail_label; no duplicate tail can appear")


def main():
    app = QApplication.instance() or QApplication(sys.argv)

    tests = [
        test_assets_and_window_flags,
        test_two_layers_same_fixed_canvas,
        test_size_and_position_persistence,
        test_click_triggers_single_jump_and_returns_exactly,
        test_drag_does_not_trigger_jump_and_layers_stay_aligned,
        test_blink_plays_during_jump,
        test_tail_rotation_does_not_resize_anything,
        test_tail_root_anchor_never_drifts,
        test_body_layer_unaffected_by_tail_rotation,
        test_blink_does_not_reset_tail_angle,
        test_missing_new_blink_asset_fails_fast_no_fallback,
        test_body_frame_with_tail_pixels_is_rejected,
        test_body_frames_tail_region_fully_transparent,
        test_blink_only_updates_body_label_never_tail_label,
        test_no_duplicate_tail_when_blinking_during_tail_wag,
    ]

    failures = 0
    for test in tests:
        try:
            test()
        except AssertionError as exc:
            failures += 1
            print(f"FAIL: {test.__name__}: {exc}")

    if _shared_fixture_dir is not None:
        shutil.rmtree(_shared_fixture_dir, ignore_errors=True)

    print()
    if failures:
        print(f"{failures} test(s) FAILED")
        sys.exit(1)
    else:
        print("ALL TESTS PASSED")


if __name__ == "__main__":
    main()
