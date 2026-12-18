package dev.wut.nativehost;

import android.os.SystemClock;
import android.view.*;
import java.lang.reflect.Method;
import java.util.*;
import org.json.*;

/** Single-display input state. Pointer IDs are local, never browser device IDs. */
final class Controls {
    private final int display, width, height, uid;
    private final Object manager;
    private final Method inject, setDisplay;
    private final Map<Integer, KeyEvent> held = new HashMap<>();
    private final List<Integer> fingers = new ArrayList<>();
    private final MotionEvent.PointerCoords[] points = new MotionEvent.PointerCoords[10];
    private long down;
    private boolean joystick, mouse;

    Controls(int display, int width, int height, int uid) throws Exception {
        this.display = display;
        this.width = width;
        this.height = height;
        this.uid = uid;
        Class<?> type;
        try { type = Class.forName("android.hardware.input.InputManagerGlobal"); }
        catch (ClassNotFoundException old) { type = Class.forName("android.hardware.input.InputManager"); }
        manager = type.getMethod("getInstance").invoke(null);
        setDisplay = InputEvent.class.getMethod("setDisplayId", int.class);
        Method method;
        try { method = type.getMethod("injectInputEvent",InputEvent.class,int.class,int.class); }
        catch (NoSuchMethodException old) { method = type.getMethod("injectInputEvent",InputEvent.class,int.class); }
        inject = method;
    }

    boolean targeted() { return inject.getParameterCount() == 3; }

    private void send(InputEvent e) throws Exception {
        setDisplay.invoke(e,display);
        boolean accepted = (Boolean)(targeted()
            ? inject.invoke(manager,e,1,uid) : inject.invoke(manager,e,1));
        if (!accepted) throw new SecurityException("Input rejected");
    }

    private void motion(int action, int source, int buttons, int[] ids, MotionEvent.PointerCoords[] coords)
        throws Exception {
        MotionEvent.PointerProperties[] props = new MotionEvent.PointerProperties[ids.length];
        for (int i=0; i<ids.length; i++) {
            props[i] = new MotionEvent.PointerProperties();
            props[i].id = ids[i];
            props[i].toolType = source == InputDevice.SOURCE_MOUSE ? MotionEvent.TOOL_TYPE_MOUSE :
                source == InputDevice.SOURCE_TOUCHSCREEN ? MotionEvent.TOOL_TYPE_FINGER : MotionEvent.TOOL_TYPE_UNKNOWN;
        }
        long now = SystemClock.uptimeMillis();
        MotionEvent e = MotionEvent.obtain(source == InputDevice.SOURCE_JOYSTICK ? now : down, now, action,
            ids.length,props,coords,0,buttons,1,1,0,0,source,0);
        try { send(e); } finally { e.recycle(); }
    }

    private void touch(int action) throws Exception {
        int[] ids = new int[fingers.size()];
        MotionEvent.PointerCoords[] coords = new MotionEvent.PointerCoords[ids.length];
        for (int i=0;i<ids.length;i++) {
            ids[i] = fingers.get(i);
            coords[i] = points[ids[i]];
        }
        motion(action, mouse ? InputDevice.SOURCE_MOUSE : InputDevice.SOURCE_TOUCHSCREEN,
            mouse && action != MotionEvent.ACTION_UP && action != MotionEvent.ACTION_CANCEL ? 1 : 0, ids, coords);
    }

    private void pad(float x, float y, float z, float rz) throws Exception {
        MotionEvent.PointerCoords p = new MotionEvent.PointerCoords();
        p.x=x; p.y=y;
        p.setAxisValue(MotionEvent.AXIS_Z,z);
        p.setAxisValue(MotionEvent.AXIS_RZ,rz);
        motion(MotionEvent.ACTION_MOVE,InputDevice.SOURCE_JOYSTICK,0,new int[]{0},new MotionEvent.PointerCoords[]{p});
        joystick = x!=0 || y!=0 || z!=0 || rz!=0;
    }

    void accept(JSONObject msg) throws Exception {
        String kind = msg.getString("kind");
        if (kind.equals("key")) {
            int code = msg.getInt("code");
            if (msg.getBoolean("pressed")) {
                if (held.containsKey(code)) return;
                long now = SystemClock.uptimeMillis();
                KeyEvent e = new KeyEvent(now,now,KeyEvent.ACTION_DOWN,code,0,msg.optInt("meta"),
                    KeyCharacterMap.VIRTUAL_KEYBOARD,0,0, KeyEvent.isGamepadButton(code) ?
                    InputDevice.SOURCE_GAMEPAD : InputDevice.SOURCE_KEYBOARD);
                held.put(code,e);
                send(e);
            } else if (held.containsKey(code)) {
                send(KeyEvent.changeAction(held.get(code),KeyEvent.ACTION_UP));
                held.remove(code);
            }
            return;
        }
        if (kind.equals("pad")) {
            JSONArray a = msg.getJSONArray("axes");
            pad((float)a.getDouble(0),(float)a.getDouble(1),(float)a.getDouble(2),(float)a.getDouble(3));
            return;
        }
        MotionEvent.PointerCoords point = new MotionEvent.PointerCoords();
        point.x = (float)msg.getDouble("x") * (width-1);
        point.y = (float)msg.getDouble("y") * (height-1);
        point.pressure = kind.equals("up") ? 0 : 1;
        point.size = 1;
        if (kind.equals("wheel")) {
            point.setAxisValue(MotionEvent.AXIS_VSCROLL, (float)msg.getDouble("delta"));
            motion(MotionEvent.ACTION_SCROLL,InputDevice.SOURCE_MOUSE,0,new int[]{0},new MotionEvent.PointerCoords[]{point});
            return;
        }
        int pointer = msg.getInt("pointer");
        int index = fingers.indexOf(pointer);
        if (kind.equals("down")) {
            if (index >= 0) return;
            if (fingers.isEmpty()) { down=SystemClock.uptimeMillis(); mouse=msg.optBoolean("mouse"); }
            else if (mouse || msg.optBoolean("mouse")) return;
            index = fingers.size();
            fingers.add(pointer);
            points[pointer]=point;
            touch(index==0 ? MotionEvent.ACTION_DOWN : MotionEvent.ACTION_POINTER_DOWN | (index<<8));
        } else if (index>=0) {
            points[pointer]=point;
            if (kind.equals("move")) touch(MotionEvent.ACTION_MOVE);
            else if (kind.equals("up")) {
                touch(fingers.size()==1 ? MotionEvent.ACTION_UP : MotionEvent.ACTION_POINTER_UP | (index<<8));
                fingers.remove(index);
            }
        }
    }

    void forget() {
        fingers.clear();
        held.clear();
        joystick = mouse = false;
    }

    void release() {
        if (!fingers.isEmpty()) {
            try { touch(MotionEvent.ACTION_CANCEL); } catch (Exception ignored) {}
            fingers.clear();
        }
        for (KeyEvent e : held.values()) {
            try { send(KeyEvent.changeAction(e,KeyEvent.ACTION_UP)); } catch (Exception ignored) {}
        }
        held.clear();
        if (joystick) try { pad(0,0,0,0); } catch (Exception ignored) {}
    }
}
