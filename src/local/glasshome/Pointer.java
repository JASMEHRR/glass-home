package local.glasshome;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.Point;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;

/**
 * A mouse pointer on the TV, moved from the phone page's touchpad, for screens the remote cannot
 * reach (picture puzzles, touch-only apps). It is drawn over everything by the Guard (accessibility
 * overlay, it takes no touches itself) and taps or drags with the Guard's gestures where it points.
 * It hides itself after 30 s without use.
 */
final class Pointer {
    private static final int SIZE = 40;
    private static final long HIDE_MS = 30000;

    private final AccessibilityService service;
    private final WindowManager wm;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final Runnable hide = this::hide;
    private View dot;
    private WindowManager.LayoutParams lp;
    private int x, y, w, h;
    /** While held (drag): the stroke so far, continued on each move. */
    private GestureDescription.StrokeDescription held;
    private int heldX, heldY;

    Pointer(AccessibilityService s) {
        service = s;
        wm = (WindowManager) s.getSystemService(Context.WINDOW_SERVICE);
        Point p = new Point();
        wm.getDefaultDisplay().getRealSize(p);
        w = p.x;
        h = p.y;
        x = w / 2;
        y = h / 2;
    }

    /** "move dx dy" | "tap" | "down" | "up" | "hide", from the phone page. */
    void command(String cmd) {
        String[] p = (cmd == null ? "" : cmd.trim()).split("\\s+");
        switch (p[0]) {
            case "hide": hide(); return;
            case "move":
                if (p.length < 3) return;
                show();
                x = clamp(x + num(p[1]), 0, w - 1);
                y = clamp(y + num(p[2]), 0, h - 1);
                place();
                if (held != null && Api.at(26)) drag(false);
                break;
            case "tap":
                show();
                if (!Api.at(24)) break; // Android 5-6: accessibility services cannot tap; the pointer only shows
                stroke(new GestureDescription.StrokeDescription(line(x, y, x, y), 0, 60));
                break;
            case "down":
                show();
                if (!Api.at(26)) break;
                heldX = x;
                heldY = y;
                held = new GestureDescription.StrokeDescription(line(x, y, x, y), 0, 50, true);
                stroke(held);
                break;
            case "up":
                if (held != null && Api.at(26)) drag(true);
                break;
            default:
                return;
        }
        ui.removeCallbacks(hide);
        ui.postDelayed(hide, HIDE_MS);
    }

    private void drag(boolean last) {
        held = held.continueStroke(line(heldX, heldY, x, y), 0, 40, !last);
        heldX = x;
        heldY = y;
        stroke(held);
        if (last) held = null;
    }

    private void stroke(GestureDescription.StrokeDescription s) {
        service.dispatchGesture(new GestureDescription.Builder().addStroke(s).build(), null, null);
    }

    private static Path line(int x0, int y0, int x1, int y1) {
        Path p = new Path();
        p.moveTo(x0, y0);
        p.lineTo(x1, y1);
        return p;
    }

    private void show() {
        if (dot != null) return;
        dot = new View(service) {
            private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG), ring = new Paint(Paint.ANTI_ALIAS_FLAG);

            @Override
            protected void onDraw(Canvas c) {
                fill.setColor(0xF2FFFFFF);
                ring.setColor(0xE6000000);
                ring.setStyle(Paint.Style.STROKE);
                ring.setStrokeWidth(4);
                float r = SIZE / 2f;
                c.drawCircle(r, r, r - 6, fill);
                c.drawCircle(r, r, r - 6, ring);
                c.drawCircle(r, r, 3, ring);
            }
        };
        lp = new WindowManager.LayoutParams(SIZE, SIZE, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
                        | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                PixelFormat.TRANSLUCENT);
        lp.gravity = Gravity.TOP | Gravity.START;
        place();
        wm.addView(dot, lp);
    }

    private void place() {
        if (lp == null) return;
        lp.x = x - SIZE / 2;
        lp.y = y - SIZE / 2;
        if (dot != null && dot.isAttachedToWindow()) wm.updateViewLayout(dot, lp);
    }

    void hide() {
        ui.removeCallbacks(hide);
        if (held != null && Api.at(26)) drag(true);
        if (dot != null) {
            try {
                wm.removeView(dot);
            } catch (RuntimeException e) {
                // already gone with the service
            }
            dot = null;
        }
    }

    private static int num(String s) {
        try {
            return Math.max(-2000, Math.min(2000, Integer.parseInt(s)));
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    private static int clamp(int v, int lo, int hi) {
        return Math.max(lo, Math.min(hi, v));
    }
}
