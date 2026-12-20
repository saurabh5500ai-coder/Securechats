"""Draws the app icon and the disguise icons (original artwork) into mobile/assets/.

Run before building:  pip install cairocffi && python3 scripts/make-icons.py
The Android build workflow runs this automatically.
"""
import math
import os
import cairocffi as cairo

S = 1024
ASSETS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets')
os.makedirs(os.path.join(ASSETS, 'disguises'), exist_ok=True)


def hexc(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def rrect(c, x, y, w, h, r):
    c.new_sub_path()
    c.arc(x + w - r, y + r, r, -math.pi / 2, 0)
    c.arc(x + w - r, y + h - r, r, 0, math.pi / 2)
    c.arc(x + r, y + h - r, r, math.pi / 2, math.pi)
    c.arc(x + r, y + r, r, math.pi, 1.5 * math.pi)
    c.close_path()


def bubble(c, k):
    c.set_source_rgb(1, 1, 1)
    r = 0.09 * k
    x, y, w, h = -0.34 * k, -0.30 * k, 0.68 * k, 0.50 * k
    c.new_sub_path()
    c.arc(x + w - r, y + r, r, -math.pi / 2, 0)
    c.arc(x + w - r, y + h - r, r, 0, math.pi / 2)
    c.line_to(x + 0.26 * k, y + h)
    c.line_to(x + 0.08 * k, y + h + 0.16 * k)
    c.line_to(x + 0.12 * k, y + h)
    c.arc(x + r, y + h - r, r, math.pi / 2, math.pi)
    c.arc(x + r, y + r, r, math.pi, 1.5 * math.pi)
    c.close_path()
    c.fill()
    c.set_source_rgb(0.12, 0.44, 0.92)
    for dx in (-0.16, 0, 0.16):
        c.arc(dx * k, -0.05 * k, 0.045 * k, 0, 2 * math.pi)
        c.fill()


def calculator(c, k):
    c.set_source_rgb(1, 1, 1)
    rrect(c, -0.34 * k, -0.42 * k, 0.68 * k, 0.84 * k, 0.08 * k)
    c.fill()
    c.set_source_rgb(*hexc('#3A4150'))
    rrect(c, -0.26 * k, -0.34 * k, 0.52 * k, 0.18 * k, 0.03 * k)
    c.fill()
    for r in range(3):
        for col in range(3):
            x = -0.26 * k + col * 0.19 * k
            y = -0.08 * k + r * 0.15 * k
            c.set_source_rgb(*hexc('#F08A24' if col == 2 else '#8A93A5'))
            rrect(c, x, y, 0.14 * k, 0.11 * k, 0.025 * k)
            c.fill()


def notes(c, k):
    c.set_source_rgb(1, 1, 1)
    rrect(c, -0.34 * k, -0.40 * k, 0.68 * k, 0.80 * k, 0.06 * k)
    c.fill()
    c.set_source_rgb(*hexc('#E9B21D'))
    rrect(c, -0.34 * k, -0.40 * k, 0.68 * k, 0.16 * k, 0.06 * k)
    c.fill()
    c.rectangle(-0.34 * k, -0.30 * k, 0.68 * k, 0.06 * k)
    c.fill()
    c.set_source_rgb(*hexc('#C9CED8'))
    c.set_line_width(0.025 * k)
    for i in range(4):
        y = -0.10 * k + i * 0.11 * k
        c.move_to(-0.24 * k, y)
        c.line_to((0.24 if i < 3 else 0.06) * k, y)
        c.stroke()


def weather(c, k):
    c.set_source_rgb(*hexc('#FFD54A'))
    c.arc(0.08 * k, -0.12 * k, 0.2 * k, 0, 2 * math.pi)
    c.fill()
    c.set_source_rgb(1, 1, 1)
    for (x, y, r) in [(-0.12, 0.10, 0.17), (0.08, 0.04, 0.2), (0.24, 0.14, 0.13)]:
        c.arc(x * k, y * k, r * k, 0, 2 * math.pi)
        c.fill()
    rrect(c, -0.30 * k, 0.08 * k, 0.68 * k, 0.2 * k, 0.1 * k)
    c.fill()


def clock(c, k):
    c.set_source_rgb(1, 1, 1)
    c.arc(0, 0, 0.38 * k, 0, 2 * math.pi)
    c.fill()
    c.set_source_rgb(*hexc('#2A2F3A'))
    for i in range(12):
        a = i * math.pi / 6
        r1, r2 = 0.30 * k, 0.34 * k
        c.set_line_width(0.025 * k)
        c.move_to(r1 * math.sin(a), -r1 * math.cos(a))
        c.line_to(r2 * math.sin(a), -r2 * math.cos(a))
        c.stroke()
    c.set_line_cap(cairo.LINE_CAP_ROUND)
    c.set_line_width(0.04 * k)
    c.move_to(0, 0)
    c.line_to(0, -0.2 * k)
    c.stroke()
    c.set_line_width(0.03 * k)
    c.move_to(0, 0)
    c.line_to(0.15 * k, 0.08 * k)
    c.stroke()
    c.set_source_rgb(*hexc('#E5484D'))
    c.arc(0, 0, 0.03 * k, 0, 2 * math.pi)
    c.fill()


def full_icon(path, draw, background, gradient=None):
    s = cairo.ImageSurface(cairo.FORMAT_RGB24, S, S)
    c = cairo.Context(s)
    if gradient:
        g = cairo.LinearGradient(0, 0, 0, S)
        g.add_color_stop_rgb(0, *hexc(gradient[0]))
        g.add_color_stop_rgb(1, *hexc(gradient[1]))
        c.set_source(g)
    else:
        c.set_source_rgb(*hexc(background))
    c.paint()
    c.translate(S / 2, S / 2)
    draw(c, S * 0.95)
    s.write_to_png(path)


def foreground(path, draw):
    # Android adaptive-icon foreground: transparent, artwork inside the middle 66%.
    s = cairo.ImageSurface(cairo.FORMAT_ARGB32, S, S)
    c = cairo.Context(s)
    c.translate(S / 2, S / 2)
    draw(c, S * 0.62)
    s.write_to_png(path)


full_icon(os.path.join(ASSETS, 'icon.png'), bubble, '#2F7CF6', gradient=('#3385FA', '#1A5CD9'))
foreground(os.path.join(ASSETS, 'android-icon-foreground.png'), bubble)

PRESETS = {
    'calculator': ('#2F3542', calculator, None),
    'notes': ('#F4C542', notes, None),
    'weather': ('#3D8BEA', weather, ('#5AA6F5', '#2F6FD6')),
    'clock': ('#1E2129', clock, None),
}
for name, (bg, fn, grad) in PRESETS.items():
    full_icon(os.path.join(ASSETS, 'disguises', f'{name}.png'), fn, bg, grad)
    foreground(os.path.join(ASSETS, 'disguises', f'{name}-fg.png'), fn)

print('Icons written to', os.path.abspath(ASSETS))
