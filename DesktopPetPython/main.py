"""
DesktopPetPython - MVP
A minimal Windows desktop pet built with PySide6.

Features:
- Transparent, frameless, always-on-top window.
- Two aligned layers sharing one fixed-size canvas:
    * Body layer (front): shows Body layer.png / Blink_01_Body.png /
      Blink_02_Body.png, cycled by the blink animation. All three are
      body-only (no tail baked in) and are validated at startup against
      Tail layer.png's own silhouette to catch any lingering tail pixels.
    * Tail layer (behind the body): shows Tail layer.png, and independently
      plays a small rotation "wag" animation pivoted at the tail root.
- Every 3-7 seconds (random), the Body layer plays a blink sequence:
  idle -> Blink_01 -> Blink_02 -> Blink_01 -> idle.
- Every 4-8 seconds (random), the Tail layer plays a short 800-1200ms wag:
  0deg -> -4deg -> +5deg -> 0deg, rotating only around the tail root -- the
  Body layer is never touched by this.
- Left-click drag to move the pet; a quick click (movement <= 5px) instead
  plays a short jump animation (position + a subtle scale bounce, applied to
  both layers together so they never visually separate).
- Right-click menu: enlarge / shrink / reset size / reset position / quit.
- Display height is scaled (aspect ratio preserved, smooth scaling), default 260px.
- Remembers window position AND last chosen size between runs (pet_position.json).

Explicitly NOT included (out of scope for this MVP):
- Walking / movement AI
- Chat / AI features
- Shop / monetization
- Growth / care mechanics
"""

import sys
import os
import json
import random

from PySide6.QtCore import (
    Qt,
    QTimer,
    QPoint,
    QPropertyAnimation,
    QVariantAnimation,
    QParallelAnimationGroup,
    QEasingCurve,
    QAbstractAnimation,
)
from PySide6.QtGui import QPixmap, QPainter, QImage
from PySide6.QtWidgets import QApplication, QWidget, QLabel, QMenu


BASE_DIR = os.path.dirname(os.path.abspath(__file__))
ASSETS_DIR = os.path.join(BASE_DIR, "assets")
CONFIG_PATH = os.path.join(BASE_DIR, "pet_position.json")

# Body layer sources (all share the same 1254x1254 canvas / alignment).
# All three must be body-only (no tail baked in) -- the tail is rendered
# exclusively by the independent Tail layer below. There is intentionally no
# fallback to the old tail-included Blink_01.png/Blink_02.png: if these
# files are missing, startup fails loudly instead of silently reverting.
BODY_IDLE_IMAGE = "Body layer.png"
BODY_BLINK_IMAGE_1 = "Blink_01_Body.png"
BODY_BLINK_IMAGE_2 = "Blink_02_Body.png"

# Tail layer source (same canvas/alignment as the body sources above).
TAIL_IMAGE = "Tail layer.png"

# --- tail-contamination check (body frames must not contain the tail) ---
# A rectangular tail bounding-box check is unreliable: the tail's bbox
# overlaps heavily with the character's own hoodie/torso, which is
# legitimately opaque there with or without a tail. Instead we only sample
# the pixels where Tail layer.png's own silhouette is opaque AND the trusted
# idle body frame is NOT already opaque there -- i.e. the sliver of screen
# space where a lingering baked-in tail would actually be visible poking out
# past the body. See compute_visible_tail_mask()/find_tail_contamination().
TAIL_CONTAMINATION_ALPHA_THRESHOLD = 20   # alpha above this counts as "visibly opaque"
TAIL_CONTAMINATION_MAX_FRACTION = 0.01    # tolerate a tiny sliver of PNG anti-aliasing noise


def _alpha_channel_bytes(pixmap: QPixmap) -> bytes:
    """Raw per-pixel alpha channel of a QPixmap, one byte per pixel, row-major."""
    image = pixmap.toImage().convertToFormat(QImage.Format.Format_RGBA8888)
    w, h = image.width(), image.height()
    raw = bytes(image.constBits())[: w * h * 4]
    return raw[3::4]  # every 4th byte is alpha in RGBA8888


def compute_visible_tail_mask(tail_pixmap: QPixmap, reference_body_pixmap: QPixmap):
    """Return (indices, width, height) for the pixels where the tail is
    actually visible: opaque in Tail layer.png but NOT already opaque in the
    trusted reference body frame (idle). Checking only this sliver -- rather
    than the tail's full rectangular bounding box -- avoids false positives
    from the body's own silhouette legitimately overlapping the tail's bbox."""
    if tail_pixmap.size() != reference_body_pixmap.size():
        raise ValueError(
            "Tail and reference body pixmaps must share the same canvas size "
            "to compute the visible-tail mask."
        )
    w, h = tail_pixmap.width(), tail_pixmap.height()
    tail_alpha = _alpha_channel_bytes(tail_pixmap)
    body_alpha = _alpha_channel_bytes(reference_body_pixmap)
    indices = [
        i
        for i in range(w * h)
        if tail_alpha[i] > TAIL_CONTAMINATION_ALPHA_THRESHOLD
        and body_alpha[i] <= TAIL_CONTAMINATION_ALPHA_THRESHOLD
    ]
    return indices, w, h


def find_tail_contamination(body_pixmap: QPixmap, visible_tail_indices):
    """Check a body-frame pixmap against the visible-tail sliver. Returns
    (contaminated_count, total_checked, fraction) -- a high fraction means
    this body frame still has tail-shaped opaque pixels where only Tail
    layer.png's tail should ever be drawn."""
    if not visible_tail_indices:
        return 0, 0, 0.0
    body_alpha = _alpha_channel_bytes(body_pixmap)
    contaminated = sum(
        1 for i in visible_tail_indices if body_alpha[i] > TAIL_CONTAMINATION_ALPHA_THRESHOLD
    )
    total = len(visible_tail_indices)
    return contaminated, total, contaminated / total

# Tail rotation pivot, in the shared *source* canvas's own pixel coordinates
# (i.e. before any display scaling is applied). Derived by locating the
# widest cross-section of Tail layer.png's alpha mask -- the thick, rounded
# end of the tail shape is anatomically its base/root, tapering toward the
# free tip at the other end. See diagnostics notes in the README for how
# this was measured.
TAIL_ROOT_SOURCE = (559, 613)

BLINK_FRAME_MS = 120        # how long each frame in the blink sequence is shown
BLINK_MIN_INTERVAL_MS = 3000   # 3 seconds
BLINK_MAX_INTERVAL_MS = 7000   # 7 seconds

SCREEN_MARGIN = 40

# --- display size settings ---
DEFAULT_HEIGHT = 260
MIN_HEIGHT = 120
MAX_HEIGHT = 500
HEIGHT_STEP = 20

# --- click-jump settings (P3.1) ---
CLICK_DRAG_THRESHOLD_PX = 5   # total mouse movement below this = click, above = drag
JUMP_DURATION_MS = 250
JUMP_HEIGHT_PX = 20
JUMP_SCALE_MIN = 0.96

# --- tail wag settings (P3.3) ---
TAIL_WAG_MIN_INTERVAL_MS = 4000   # 4 seconds
TAIL_WAG_MAX_INTERVAL_MS = 8000   # 8 seconds
TAIL_WAG_MIN_DURATION_MS = 800
TAIL_WAG_MAX_DURATION_MS = 1200
TAIL_ANGLE_LEFT = -4.0
TAIL_ANGLE_RIGHT = 5.0


class DesktopPet(QWidget):
    def __init__(self):
        super().__init__()

        # --- window setup: transparent, frameless, always on top, no taskbar icon ---
        self.setWindowFlags(
            Qt.FramelessWindowHint
            | Qt.WindowStaysOnTopHint
            | Qt.Tool
        )
        self.setAttribute(Qt.WA_TranslucentBackground)

        # --- load original (unscaled) sprite sources ---
        # No fallback to the old tail-included Blink_01.png/Blink_02.png: if
        # the new body-only files are missing, fail loudly at startup.
        body_image_files = {
            "idle": BODY_IDLE_IMAGE,
            "blink1": BODY_BLINK_IMAGE_1,
            "blink2": BODY_BLINK_IMAGE_2,
        }
        self._body_source_pixmaps = {
            key: QPixmap(os.path.join(ASSETS_DIR, filename))
            for key, filename in body_image_files.items()
        }
        for key, pix in self._body_source_pixmaps.items():
            if pix.isNull():
                expected_path = os.path.join(ASSETS_DIR, body_image_files[key])
                raise FileNotFoundError(
                    f"Could not load required body asset '{body_image_files[key]}' "
                    f"for frame '{key}'. Expected it at: {expected_path}. This file "
                    f"must exist -- there is no fallback to the older tail-included "
                    f"Blink images."
                )

        self._tail_source_pixmap = QPixmap(os.path.join(ASSETS_DIR, TAIL_IMAGE))
        if self._tail_source_pixmap.isNull():
            raise FileNotFoundError(
                f"Could not load tail asset. Expected '{TAIL_IMAGE}' in: {ASSETS_DIR}"
            )

        # all four source images are expected to share one aligned canvas
        reference_size = self._body_source_pixmaps["idle"].size()
        for name, pix in {
            body_image_files["blink1"]: self._body_source_pixmaps["blink1"],
            body_image_files["blink2"]: self._body_source_pixmaps["blink2"],
            TAIL_IMAGE: self._tail_source_pixmap,
        }.items():
            if pix.size() != reference_size:
                print(
                    f"[DesktopPet] Warning: {name} size {pix.size().toTuple()} does not "
                    f"match Body layer size {reference_size.toTuple()}; tail root alignment "
                    f"may be off."
                )

        # --- validate: body frames must not contain any tail pixels ---
        # Tail layer.png is the sole owner of the tail; if a body frame still
        # has tail-shaped opaque pixels, blinking would visually double up
        # with the independently-wagging Tail layer. Checked against the
        # tail's own silhouette (not its bounding box) restricted to the part
        # not already covered by the trusted idle body frame -- see
        # compute_visible_tail_mask() for why a plain bbox check is unreliable.
        visible_tail_indices, _, _ = compute_visible_tail_mask(
            self._tail_source_pixmap, self._body_source_pixmaps["idle"]
        )
        for key, pix in self._body_source_pixmaps.items():
            contaminated, total, fraction = find_tail_contamination(pix, visible_tail_indices)
            if total and fraction > TAIL_CONTAMINATION_MAX_FRACTION:
                raise ValueError(
                    f"Body frame '{key}' ({body_image_files[key]}) still appears to "
                    f"contain tail pixels: {contaminated}/{total} ({fraction:.1%}) of the "
                    f"tail's visible silhouette region is opaque in this body frame. Body "
                    f"frames must not include the tail -- it is rendered exclusively by "
                    f"'{TAIL_IMAGE}' as an independent layer. Please re-export this frame "
                    f"without the tail."
                )

        # composited pixmaps actually shown (rebuilt only when the user changes size)
        self.body_pixmaps = {}
        self._tail_scaled_pixmap = None
        self.current_height = DEFAULT_HEIGHT
        self._canvas_size = None
        self._scale_factor = 1.0
        self._tail_root_display = (0.0, 0.0)
        self._current_frame = "idle"
        self._current_scale = 1.0  # click-jump scale bounce factor (1.0 = 100%)
        self._tail_angle = 0.0     # current tail-wag rotation, degrees

        # tail layer goes in first so it stays BEHIND the body layer (z-order:
        # later-added / raised children paint on top of earlier ones).
        self.tail_label = QLabel(self)
        self.tail_label.setAttribute(Qt.WA_TranslucentBackground)
        self.tail_label.setStyleSheet("background: transparent;")

        self.body_label = QLabel(self)
        self.body_label.setAttribute(Qt.WA_TranslucentBackground)
        self.body_label.setStyleSheet("background: transparent;")
        self.body_label.raise_()  # belt-and-braces: guarantee body renders on top

        # --- drag / click state ---
        self._drag_offset = None
        self._press_global_pos = None
        self._is_dragging = False

        # --- click-jump animation (P3.1) ---
        self._jump_base_pos = None
        self._jump_pos_anim = QPropertyAnimation(self, b"pos", self)
        self._jump_pos_anim.setDuration(JUMP_DURATION_MS)
        self._jump_pos_anim.setEasingCurve(QEasingCurve.Type.InOutQuad)

        self._jump_scale_anim = QVariantAnimation(self)
        self._jump_scale_anim.setDuration(JUMP_DURATION_MS)
        self._jump_scale_anim.setEasingCurve(QEasingCurve.Type.InOutQuad)
        self._jump_scale_anim.valueChanged.connect(self._on_jump_scale_changed)

        self._jump_group = QParallelAnimationGroup(self)
        self._jump_group.addAnimation(self._jump_pos_anim)
        self._jump_group.addAnimation(self._jump_scale_anim)
        self._jump_group.finished.connect(self._on_jump_finished)

        # --- tail wag animation (P3.3) ---
        self._tail_wag_anim = QVariantAnimation(self)
        self._tail_wag_anim.setEasingCurve(QEasingCurve.Type.InOutSine)
        self._tail_wag_anim.valueChanged.connect(self._on_tail_angle_changed)
        self._tail_wag_anim.finished.connect(self._on_tail_wag_finished)

        # --- restore last size + position (or fall back to defaults) ---
        self._load_state()

        # --- blink scheduling ---
        self._blink_queue = []
        self._blink_timer = QTimer(self)
        self._blink_timer.setSingleShot(True)
        self._blink_timer.timeout.connect(self._advance_blink)
        self._schedule_next_blink()

        # --- tail wag scheduling ---
        self._schedule_next_tail_wag()

    # ------------------------------------------------------------------
    # Display size (fixed animation canvas, shared by both layers)
    # ------------------------------------------------------------------
    def _apply_height(self, height):
        """Recompute the fixed display canvas and re-bake both layers into
        it. Body and Tail sources share one source canvas, so a single
        uniform scale factor keeps them perfectly aligned at any size. This
        is the ONLY place that resizes the window/labels, and it only ever
        runs when the user explicitly changes the size (initial load,
        enlarge/shrink, reset size) -- never during blink or tail-wag."""
        height = max(MIN_HEIGHT, min(MAX_HEIGHT, int(height)))
        self.current_height = height

        idle_src = self._body_source_pixmaps["idle"]
        src_w, src_h = idle_src.width(), idle_src.height()
        scale = height / src_h
        canvas_width = round(src_w * scale)
        canvas_height = round(src_h * scale)
        self._canvas_size = (canvas_width, canvas_height)
        self._scale_factor = scale
        self._tail_root_display = (TAIL_ROOT_SOURCE[0] * scale, TAIL_ROOT_SOURCE[1] * scale)

        self.body_pixmaps = {
            key: pix.scaled(
                canvas_width, canvas_height,
                Qt.AspectRatioMode.IgnoreAspectRatio, Qt.TransformationMode.SmoothTransformation,
            )
            for key, pix in self._body_source_pixmaps.items()
        }
        self._tail_scaled_pixmap = self._tail_source_pixmap.scaled(
            canvas_width, canvas_height,
            Qt.AspectRatioMode.IgnoreAspectRatio, Qt.TransformationMode.SmoothTransformation,
        )

        self.resize(canvas_width, canvas_height)
        self.body_label.resize(canvas_width, canvas_height)
        self.body_label.move(0, 0)
        self.tail_label.resize(canvas_width, canvas_height)
        self.tail_label.move(0, 0)

        self._refresh_display()

    def _change_size(self, delta=0, absolute=None):
        self._cancel_jump()  # avoid resizing while a jump animation is mid-flight
        target = absolute if absolute is not None else self.current_height + delta
        self._apply_height(target)
        self._save_state()

    # ------------------------------------------------------------------
    # Rendering
    #
    # Body and Tail are two separate QLabels stacked in the same fixed
    # canvas. Body shows whichever blink frame is current; Tail shows the
    # (cached) scaled tail image rotated around its root anchor. The
    # click-jump scale bounce is applied to both layers identically so they
    # never visually separate. Neither layer is ever resized outside of
    # _apply_height -- only setPixmap() is used frame-to-frame.
    # ------------------------------------------------------------------
    def _apply_scale_bounce(self, base_pixmap, scale):
        if abs(scale - 1.0) < 1e-3:
            return base_pixmap

        cw, ch = base_pixmap.width(), base_pixmap.height()
        new_w = max(1, round(cw * scale))
        new_h = max(1, round(ch * scale))
        scaled = base_pixmap.scaled(
            new_w, new_h, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation
        )

        canvas = QPixmap(cw, ch)
        canvas.fill(Qt.transparent)
        x = (cw - scaled.width()) // 2
        y = (ch - scaled.height()) // 2

        painter = QPainter(canvas)
        painter.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform)
        painter.drawPixmap(x, y, scaled)
        painter.end()

        return canvas

    def _compose_tail(self, angle_degrees):
        cw, ch = self._canvas_size
        if abs(angle_degrees) < 1e-6:
            return self._tail_scaled_pixmap

        canvas = QPixmap(cw, ch)
        canvas.fill(Qt.transparent)

        rx, ry = self._tail_root_display

        painter = QPainter(canvas)
        painter.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform)
        painter.translate(rx, ry)
        painter.rotate(angle_degrees)
        painter.translate(-rx, -ry)
        painter.drawPixmap(0, 0, self._tail_scaled_pixmap)
        painter.end()

        return canvas

    def _refresh_body_display(self):
        frame_pixmap = self.body_pixmaps[self._current_frame]
        self.body_label.setPixmap(self._apply_scale_bounce(frame_pixmap, self._current_scale))

    def _refresh_tail_display(self):
        tail_pixmap = self._compose_tail(self._tail_angle)
        self.tail_label.setPixmap(self._apply_scale_bounce(tail_pixmap, self._current_scale))

    def _refresh_display(self):
        self._refresh_body_display()
        self._refresh_tail_display()

    # ------------------------------------------------------------------
    # Blink animation (Body layer only)
    # ------------------------------------------------------------------
    def _schedule_next_blink(self):
        delay = random.randint(BLINK_MIN_INTERVAL_MS, BLINK_MAX_INTERVAL_MS)
        QTimer.singleShot(delay, self._start_blink_sequence)

    def _start_blink_sequence(self):
        self._blink_queue = ["blink1", "blink2", "blink1", "idle"]
        self._advance_blink()

    def _advance_blink(self):
        if not self._blink_queue:
            self._schedule_next_blink()
            return

        frame = self._blink_queue.pop(0)
        self._current_frame = frame
        self._refresh_body_display()  # Body layer only -- Tail is untouched

        if self._blink_queue:
            self._blink_timer.start(BLINK_FRAME_MS)
        else:
            # last frame (idle) is showing; wait it out, then start the next random cycle
            QTimer.singleShot(BLINK_FRAME_MS, self._schedule_next_blink)

    # ------------------------------------------------------------------
    # Drag with left mouse button / click detection (P3.1)
    #
    # A left-button press starts a "candidate" interaction. It only becomes
    # a drag once the cumulative mouse movement exceeds
    # CLICK_DRAG_THRESHOLD_PX; if the button is released before that happens,
    # it is treated as a click and triggers the jump animation instead.
    # Both layers are children of this window, so moving the window during a
    # drag (or a jump) moves Body and Tail together automatically.
    # ------------------------------------------------------------------
    def mousePressEvent(self, event):
        if event.button() == Qt.LeftButton:
            self._cancel_jump()  # never drag and jump-animate at the same time
            self._press_global_pos = event.globalPosition().toPoint()
            self._drag_offset = self._press_global_pos - self.pos()
            self._is_dragging = False
        event.accept()

    def mouseMoveEvent(self, event):
        if self._drag_offset is not None and (event.buttons() & Qt.LeftButton):
            current_global = event.globalPosition().toPoint()

            if not self._is_dragging:
                moved = current_global - self._press_global_pos
                distance = (moved.x() ** 2 + moved.y() ** 2) ** 0.5
                if distance > CLICK_DRAG_THRESHOLD_PX:
                    self._is_dragging = True

            if self._is_dragging:
                self.move(current_global - self._drag_offset)
        event.accept()

    def mouseReleaseEvent(self, event):
        if event.button() == Qt.LeftButton:
            if self._drag_offset is not None and not self._is_dragging:
                # released without ever exceeding the drag threshold -> a click
                self._trigger_jump()
            self._drag_offset = None
            self._is_dragging = False
            self._press_global_pos = None
        event.accept()

    # ------------------------------------------------------------------
    # Click-jump animation (P3.1)
    #
    # Animates the window ~JUMP_HEIGHT_PX upward and back (QPropertyAnimation
    # on the widget's built-in "pos" property) together with a subtle
    # scale-down/back bounce (QVariantAnimation), applied identically to both
    # the Body and Tail layers so they move as one. Total duration
    # ~JUMP_DURATION_MS.
    # ------------------------------------------------------------------
    def _trigger_jump(self):
        if self._jump_group.state() == QAbstractAnimation.State.Running:
            return  # a jump is already playing -- never stack animations

        base = self.pos()
        self._jump_base_pos = base
        peak = QPoint(base.x(), base.y() - JUMP_HEIGHT_PX)

        self._jump_pos_anim.setKeyValueAt(0.0, base)
        self._jump_pos_anim.setKeyValueAt(0.5, peak)
        self._jump_pos_anim.setKeyValueAt(1.0, base)

        self._jump_scale_anim.setKeyValueAt(0.0, 1.0)
        self._jump_scale_anim.setKeyValueAt(0.5, JUMP_SCALE_MIN)
        self._jump_scale_anim.setKeyValueAt(1.0, 1.0)

        self._jump_group.start()

    def _on_jump_scale_changed(self, value):
        self._current_scale = float(value)
        self._refresh_display()

    def _on_jump_finished(self):
        # snap back exactly, regardless of any floating point/rounding drift
        if self._jump_base_pos is not None:
            self.move(self._jump_base_pos)
        self._current_scale = 1.0
        self._jump_base_pos = None
        self._refresh_display()

    def _cancel_jump(self):
        """Stop an in-flight jump immediately and restore the exact resting
        position/scale. Called before dragging starts and before closing, so
        the jump can never leave the saved position in a bad state."""
        if self._jump_group.state() == QAbstractAnimation.State.Running:
            self._jump_group.stop()
        if self._jump_base_pos is not None:
            self.move(self._jump_base_pos)
        self._current_scale = 1.0
        self._jump_base_pos = None
        self._refresh_display()

    # ------------------------------------------------------------------
    # Tail wag animation (P3.3, Tail layer only)
    #
    # Every 4-8s (random), plays a brief 800-1200ms (random) rotation:
    # 0 -> -4 -> +5 -> 0 degrees, pivoted at TAIL_ROOT_SOURCE (scaled to the
    # current display size). This never touches the Body layer, never
    # resizes anything, and never changes the pivot point itself -- only the
    # rotation angle changes, so the root anchor never drifts.
    # ------------------------------------------------------------------
    def _schedule_next_tail_wag(self):
        delay = random.randint(TAIL_WAG_MIN_INTERVAL_MS, TAIL_WAG_MAX_INTERVAL_MS)
        QTimer.singleShot(delay, self._start_tail_wag)

    def _start_tail_wag(self):
        if self._tail_wag_anim.state() == QAbstractAnimation.State.Running:
            return  # already wagging -- shouldn't normally happen, but never stack

        duration = random.randint(TAIL_WAG_MIN_DURATION_MS, TAIL_WAG_MAX_DURATION_MS)
        self._tail_wag_anim.setDuration(duration)
        self._tail_wag_anim.setKeyValueAt(0.0, 0.0)
        self._tail_wag_anim.setKeyValueAt(1 / 3, TAIL_ANGLE_LEFT)
        self._tail_wag_anim.setKeyValueAt(2 / 3, TAIL_ANGLE_RIGHT)
        self._tail_wag_anim.setKeyValueAt(1.0, 0.0)

        self._tail_wag_anim.start()

    def _on_tail_angle_changed(self, value):
        self._tail_angle = float(value)
        self._refresh_tail_display()  # Tail layer only -- Body is untouched

    def _on_tail_wag_finished(self):
        self._tail_angle = 0.0
        self._refresh_tail_display()
        self._schedule_next_tail_wag()

    # ------------------------------------------------------------------
    # Right-click menu
    # ------------------------------------------------------------------
    def contextMenuEvent(self, event):
        menu = QMenu(self)
        enlarge_action = menu.addAction("放大")
        shrink_action = menu.addAction("縮小")
        reset_size_action = menu.addAction("重設大小")
        menu.addSeparator()
        reset_pos_action = menu.addAction("重設位置")
        quit_action = menu.addAction("關閉程式")

        chosen = menu.exec(event.globalPos())
        if chosen == enlarge_action:
            self._change_size(delta=HEIGHT_STEP)
        elif chosen == shrink_action:
            self._change_size(delta=-HEIGHT_STEP)
        elif chosen == reset_size_action:
            self._change_size(absolute=DEFAULT_HEIGHT)
        elif chosen == reset_pos_action:
            self._reset_position()
            self._save_state()
        elif chosen == quit_action:
            self.close()

    def _reset_position(self):
        self._cancel_jump()  # a jump mid-flight has its own "base pos" bookkeeping
        screen = QApplication.primaryScreen().availableGeometry()
        x = screen.right() - self.width() - SCREEN_MARGIN
        y = screen.bottom() - self.height() - SCREEN_MARGIN
        self.move(x, y)

    # ------------------------------------------------------------------
    # State persistence (position + size)
    # ------------------------------------------------------------------
    def _load_state(self):
        height = DEFAULT_HEIGHT
        pos = None

        if os.path.isfile(CONFIG_PATH):
            try:
                with open(CONFIG_PATH, "r", encoding="utf-8") as f:
                    data = json.load(f)
                if "height" in data:
                    height = int(data["height"])
                if "x" in data and "y" in data:
                    pos = QPoint(int(data["x"]), int(data["y"]))
            except (json.JSONDecodeError, KeyError, ValueError, OSError):
                height = DEFAULT_HEIGHT
                pos = None

        self._apply_height(height)

        if pos is None:
            self._reset_position()
        else:
            self.move(pos)

    def _save_state(self):
        pos = self.pos()
        try:
            with open(CONFIG_PATH, "w", encoding="utf-8") as f:
                json.dump({"x": pos.x(), "y": pos.y(), "height": self.current_height}, f)
        except OSError:
            pass

    def closeEvent(self, event):
        self._cancel_jump()  # never persist a mid-jump position
        self._save_state()
        super().closeEvent(event)


def main():
    app = QApplication(sys.argv)
    app.setQuitOnLastWindowClosed(True)

    pet = DesktopPet()
    pet.show()

    sys.exit(app.exec())


if __name__ == "__main__":
    main()
