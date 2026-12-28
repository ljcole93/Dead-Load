"""The colors and the fine bumps of skin, cloth and leather, worked out point by point."""

import json

import numpy as np

from places import WORK
from shape import smooth

J = {k: np.array(v) for k, v in json.load(open(f'{WORK}/joints.json')).items()}
# Set for each look, so that no two are blotched and stained alike.
shift = 0
table = np.random.default_rng(3).random((64, 64, 64)).astype(np.float32)


def noise(p, scale, seed=0):
    q = p * scale + seed * 17.31 + shift
    i = np.floor(q).astype(np.int64)
    f = q - i
    f = f * f * (3 - 2 * f)
    out = 0
    for a in (0, 1):
        for b in (0, 1):
            for c in (0, 1):
                w = (f[:, 0] if a else 1 - f[:, 0]) * (f[:, 1] if b else 1 - f[:, 1]) * (f[:, 2] if c else 1 - f[:, 2])
                out = out + w * table[(i[:, 0] + a) & 63, (i[:, 1] + b) & 63, (i[:, 2] + c) & 63]
    return out


def cloud(p, scale, seed=0, octaves=4):
    out = 0
    k = 0.5
    total = 0
    for o in range(octaves):
        out = out + k * noise(p, scale * 2**o, seed + o * 3)
        total += k
        k *= 0.5
    return out / total


def mix(a, b, t):
    return a + (np.asarray(b) - a) * np.clip(t, 0, 1)[:, None]


def bump_at(x, at, wide):
    return np.exp(-(((x - at) / wide) ** 2))


def paint_skin(look, p, s, n, kind, cav, mouth, bend):
    global shift
    shift = look.shift
    skin = lambda *rgb: np.array(rgb) * look.tone
    c = np.tile([0.60, 0.575, 0.49], (len(p), 1))
    h = np.zeros(len(p))
    head = p[:, 2] > 0.40
    head &= abs(p[:, 0]) < 0.125
    ax = abs(p[:, 0])
    c = mix(c, (0.47, 0.385, 0.375), smooth(0.45, 0.75, cloud(p, 16, 1)) * 0.75)
    c = mix(c, (0.43, 0.47, 0.385), smooth(0.42, 0.72, cloud(p, 9, 2)) * 0.6)
    c *= (0.90 + 0.2 * noise(p, 420, 3))[:, None] * look.tone
    # veins under the skin
    vein = np.exp(-(((cloud(p, 26, 4, 3) - 0.5) / 0.016) ** 2)) * smooth(0.35, 0.6, noise(p, 14, 5))
    place = np.where(head, smooth(0.03, 0.055, ax) * smooth(0.66, 0.70, p[:, 2]) * 0.6 + smooth(0.66, 0.62, p[:, 2]) * 0.8, 0.7)
    c = mix(c, skin(0.27, 0.30, 0.36), vein * place * 0.6)
    h += vein * place * 0.0003
    # deep-set eyes
    for k in (1, -1):
        d = np.linalg.norm((p - np.array([k * 0.0300, -0.130, 0.793])) * np.array([0.8, 1, 1.15]), axis=1)
        c = mix(c, skin(0.255, 0.165, 0.165), np.exp(-((d / 0.0185) ** 2)) * 0.92 * head)
        c = mix(c, (0.36, 0.12, 0.10), np.exp(-(((d - 0.0125) / 0.003) ** 2)) * 0.45 * head)
        if k == look.blind:
            c = mix(c, (0.13, 0.035, 0.033), smooth(1.5, 0.9, d / 0.0165 + 0.8 * (cloud(p, 90, 74) - 0.5)) * 0.92 * head)
        brow = (
            bump_at(p[:, 2], 0.812 + 0.10 * (ax - 0.03) - 6 * (ax - 0.032) ** 2, 0.0042)
            * smooth(0.012, 0.018, ax)
            * smooth(0.056, 0.045, ax)
            * (p[:, 1] < -0.09)
            * (p[:, 0] * k > 0)
        )
        c = mix(c, np.array(look.hair) * 1.02, brow * smooth(0.3, 0.6, noise(p * np.array([1, 1, 0.35]), 700, 6)) * 0.85)
    # lips, nose and ears have lost their blood
    lip = np.exp(-((((p[:, 2] - 0.7225) / 0.020) ** 2 + (p[:, 0] / 0.030) ** 2) ** 2)) * (p[:, 1] < -0.115) * head
    c = mix(c, skin(0.33, 0.215, 0.205), lip * 0.7)
    c = mix(c, skin(0.40, 0.27, 0.255), np.exp(-((np.linalg.norm(p - np.array([0, -0.178, 0.768]), axis=1) / 0.016) ** 2)) * 0.6)
    c = mix(c, skin(0.41, 0.30, 0.28), smooth(0.076, 0.086, ax) * head * (p[:, 2] > 0.72) * 0.6)
    # wrinkles
    fore = (
        smooth(0.822, 0.830, p[:, 2]) * smooth(0.866, 0.846, p[:, 2]) * smooth(0.050, 0.030, ax) * (0.1 + 0.7 * noise(p, 30, 62)) * (p[:, 1] < -0.08)
    )
    line = np.sin((p[:, 2] + 0.004 * noise(p, 34, 8) * 2.2 + 0.10 * p[:, 0] ** 2 * 8) * 2 * np.pi / 0.0115)
    h += fore * np.minimum(line, 0.2) * 0.0005
    c *= (1 - 0.13 * fore * smooth(-0.5, -1, line))[:, None]
    h += (noise(p, 300, 9) - 0.5) * 0.00045 + (cloud(p, 90, 10, 2) - 0.5) * 0.0006
    # thin hair, gone at the temples
    q = p - np.array([0, -0.045, 0.80])
    scalp = (q[:, 1] * 0.72 + q[:, 2] * 0.70) - 0.012 - 0.55 * np.maximum(ax - 0.030, 0) * (p[:, 1] < -0.05) + 0.02 * (cloud(p, 45, 11) - 0.5)
    side = smooth(0.0, 0.02, p[:, 1] + 0.055) * smooth(0.735, 0.755, p[:, 2]) * (ax > 0.05) * (p[:, 2] > 0.735)
    hairy = np.maximum(smooth(0, 0.022, scalp), side * smooth(0.765, 0.800, p[:, 2] + 0.25 * (p[:, 1] + 0.02))) * head * (p[:, 2] > 0.70)
    strand = noise(p * np.array([1, 0.22, 0.22]), 900, 12) * 0.6 + noise(p * np.array([1, 0.3, 0.3]), 420, 13) * 0.4
    bald = smooth(0.62, 0.35, cloud(p, 24, 14))
    hairy = smooth(0.12, 0.75, hairy + 0.55 * (strand - 0.5))
    hairy *= min(1, look.haired + 0.22)
    c = mix(c, look.hair, hairy * (0.62 + 0.36 * smooth(0.36, 0.62, strand)) * (0.72 + 0.28 * bald) * max(1, look.haired))
    h += hairy * strand * 0.0016
    stubble = smooth(0.755, 0.735, p[:, 2]) * smooth(0.668, 0.68, p[:, 2]) * smooth(0.62, 0.78, noise(p, 1100, 15)) * (p[:, 1] < -0.03) * head
    c = mix(c, (0.22, 0.20, 0.18), stubble * 0.55)
    if look.beard:
        # Up the sides to meet the hair, over the lip, and off under the jaw.
        lips = ((p[:, 2] - 0.7225) / 0.0105) ** 2 + (p[:, 0] / 0.024) ** 2
        top = np.interp(ax, [0, 0.020, 0.034, 0.055, 0.075], [0.747, 0.743, 0.728, 0.748, 0.790]) + 0.010 * (cloud(p, 60, 75) - 0.5)
        beard = smooth(0.004, -0.004, p[:, 2] - top) * smooth(0.655, 0.680, p[:, 2]) * (p[:, 1] < 0.0) * smooth(0.7, 1.4, lips) * head
        curl = noise(p * np.array([1, 1, 0.35]), 620, 76) * 0.6 + noise(p * np.array([1, 1, 0.4]), 300, 77) * 0.4
        beard = smooth(0.15, 0.7, beard + 0.6 * (curl - 0.5)) * look.beard
        c = mix(c, np.array(look.hair) * 0.92, beard * (0.60 + 0.38 * smooth(0.35, 0.62, curl)))
        h += beard * curl * 0.0022
    if look.burned:
        # Raw and wet, with black crusts, from his scalp to his fingers.
        edge = np.where(head, p[:, 0] * 9 - 0.12 + 1.2 * (p[:, 1] + 0.05), 0.55 * (s[:, 0] > 0) - 0.12) + 1.5 * (cloud(p, 22, 78) - 0.5)
        raw = smooth(-0.02, 0.14, edge) * np.where(head, smooth(0.60, 0.66, p[:, 2]), 1)
        rough = 0.6 * cloud(p, 60, 79) + 0.4 * noise(p, 230, 80)
        c = mix(c, mix(np.tile([0.36, 0.165, 0.135], (len(p), 1)), (0.50, 0.33, 0.25), smooth(0.5, 0.7, cloud(p, 40, 81))), raw * 0.88)
        c = mix(c, (0.070, 0.055, 0.050), raw * smooth(0.47, 0.60, rough))
        h += raw * (rough - 0.5) * 0.0042
    # what killed him
    for at, size, deep in look.wounds:
        d = np.linalg.norm((p - np.array(at)) * (np.array([1, 1, 0.62]) if size < 0.02 else 1), axis=1) * (1 + 0.9 * (cloud(p, 85, 16, 3) - 0.5))
        t = d / size
        c = mix(c, (0.40, 0.205, 0.18), smooth(1.75, 1.0, t) * 0.7 * head)
        c = mix(c, (0.235, 0.045, 0.04), smooth(1.05, 0.85, t) * head)
        c = mix(c, (0.095, 0.022, 0.024), smooth(0.8, 0.25, t + 0.7 * (noise(p, 240, 17) - 0.5)) * head)
        h += head * (
            -deep * smooth(1.05, 0.55, t) + 0.0009 * np.exp(-(((t - 1.12) / 0.16) ** 2)) + 0.0011 * smooth(1, 0.8, t) * (noise(p, 260, 18) - 0.5)
        )
        run = (
            smooth(at[2] + 0.004, at[2] - 0.004, p[:, 2])
            * smooth(0.05 + 0.10 * noise(p * np.array([1, 1, 0]), 95, 19), 0, at[2] - p[:, 2])
            * smooth(size * 0.8, size * 0.35, abs(p[:, 0] - at[0]) + 0.6 * size * (noise(p, 60, 20) - 0.5))
            * (p[:, 1] < at[1] + 0.035)
        )
        c = mix(c, (0.215, 0.045, 0.04), run * 0.8 * head)
    # what it last ate
    y0 = 0.722
    spill = smooth(0.041, 0.022, ax + 0.02 * (cloud(p, 60, 21) - 0.5)) * smooth(0.735, 0.722, p[:, 2])
    drip = 0.030 + 0.16 * noise(p * np.array([1, 0, 0]), 120, 22) ** 2.2
    front = (p[:, 1] < np.polyval(bend, p[:, 0] ** 2) + 0.045) | (p[:, 2] < 0.665)
    got = (
        np.maximum(
            spill * smooth(drip + 0.006, drip - 0.006, y0 - p[:, 2]),
            np.exp(-(((p[:, 2] - 0.712) / 0.021) ** 2 + (p[:, 0] / 0.034) ** 2)) * smooth(0.36, 0.56, cloud(p, 70, 23) + 0.13),
        )
        * head
        * front
        * look.fed
    )
    c = mix(c, (0.205, 0.045, 0.04), got * 0.86)
    c = mix(c, (0.105, 0.03, 0.03), got * smooth(0.5, 0.7, noise(p, 130, 24)) * 0.7)
    chest = smooth(0.62, 0.52, p[:, 2]) * head
    c = mix(c, (0.20, 0.05, 0.045), chest * smooth(0.50, 0.72, 0.6 * cloud(p, 34, 25) + 0.4 * cloud(p, 130, 68)) * 0.6 * look.fed)
    # hands: darker towards the fingertips, and one of them wet
    far = smooth(0.515, 0.62, abs(s[:, 0])) * ~head
    c = mix(c, skin(0.285, 0.215, 0.205), far * (0.45 + 0.5 * cloud(p, 40, 26)))
    reach = smooth(0.44, 0.60, abs(s[:, 0])) * np.where(p[:, 0] * look.hand > 0, 1.0, 0.55)
    streak = 0.55 * cloud(s * np.array([0.35, 1, 1]), 95, 27) + 0.45 * noise(p, 330, 63)
    wet = ~head * smooth(0.62, 0.44, streak + 0.42 * (1 - reach))
    c *= 1 - wet[:, None] * (1 - np.array([0.44, 0.13, 0.11]))
    c = mix(c, (0.10, 0.03, 0.03), wet * smooth(0.5, 0.7, noise(p, 120, 64)) * 0.6)
    h += ~head * (np.exp(-(((cloud(p * np.array([1, 1, 1]), 48, 28, 2) - 0.5) / 0.03) ** 2)) * 0.0004)
    c = mix(c, (0.17, 0.15, 0.13), smooth(0.0, 0.0016, -cav[1]) * 0.30 + smooth(0.5, 0.8, cloud(p, 22, 29)) * 0.28)
    # the inside of the mouth, eyes and teeth
    c = np.where((mouth)[:, None], np.array([0.085, 0.028, 0.03]) * (0.7 + 0.6 * noise(p, 150, 30))[:, None], c)
    for k in (1, -1):
        m = (kind == 1) & (p[:, 0] * k > 0)
        r = np.hypot(p[:, 0] - k * 0.0298 + 0.0012, p[:, 2] - 0.7935)
        e = np.tile([0.74, 0.715, 0.62], (len(p), 1))
        e = mix(e, (0.42, 0.20, 0.16), smooth(0.0075, 0.0145, r) * 0.6 * (0.5 + noise(p, 300, 31)))
        e = mix(e, (0.47, 0.52, 0.52), smooth(0.0064, 0.0056, r))
        e = mix(e, (0.66, 0.69, 0.67), smooth(0.0050, 0.0024, r) * 0.7)
        e = mix(e, (0.30, 0.32, 0.33), smooth(0.0024, 0.0017, r))
        if k == look.blind:
            e = np.array([0.20, 0.045, 0.042]) * (0.45 + 0.9 * noise(p, 260, 82))[:, None]
        c = np.where(m[:, None], e, c)
    m = kind == 2
    e = np.tile([0.56, 0.49, 0.35], (len(p), 1)) * (0.75 + 0.4 * noise(p, 200, 32))[:, None]
    e = mix(
        e,
        (0.10, 0.04, 0.035),
        np.maximum(
            smooth(0.35, 0.12, abs(np.sin(p[:, 0] * np.pi / 0.0076))),
            smooth(0.55, 0.7, noise(p, 170, 33)) * 0.8,
        ),
    )
    c = np.where(m[:, None], e, c)
    m = kind == 3
    c = np.where(m[:, None], np.array([0.20, 0.07, 0.07]), c)
    h[kind > 0] = 0
    h[mouth] = 0
    return c, h


def paint_cloth(look, p, r, n, zone, cav):
    global shift
    shift = look.shift
    lining = zone == 6
    zone = np.where(lining, 1, zone)
    legs = zone >= 3
    c = np.where(legs[:, None], np.array(look.trousers), np.array(look.shirt))
    h = np.zeros(len(p))
    ax = abs(r[:, 0])
    front = r[:, 1] < np.interp(r[:, 2], [-0.7, -0.3, 0.1, 0.3, 0.6], [-0.0, -0.01, 0.0, -0.015, -0.02])
    arm = np.zeros(len(p))
    inarm = np.zeros(len(p), bool)
    for q in 'LR':
        a, e, w = J['arm' + q], J['forearm' + q], J['hand' + q]
        k = 1 if q == 'L' else -1
        m = (r[:, 0] * k > 0.17) & (r[:, 2] > 0.18) & ~legs
        u = (e - a) / np.linalg.norm(e - a)
        v = (w - e) / np.linalg.norm(w - e)
        along = np.where((r - e) @ v > 0, np.linalg.norm(e - a) + (r - e) @ v, (r - a) @ u)
        m &= along > 0.0
        arm = np.where(m, along, arm)
        inarm |= m
    trunk = ~legs & ~inarm
    if look.checked:
        # Woven bands, round and along whatever part they are on.
        side = np.where(inarm, r[:, 1] + r[:, 2] * 0.6, 0.155 * np.arctan2(r[:, 0], -(r[:, 1] - 0.02)))
        along = np.where(inarm, arm, r[:, 2])
        for u in (side, along):
            at = (u / 0.056) % 1
            c = np.where(legs[:, None], c, mix(c, (0.105, 0.105, 0.125), smooth(0.30, 0.25, abs(at - 0.5)) * 0.52))
            c = np.where(legs[:, None], c, mix(c, (0.43, 0.41, 0.36), smooth(0.045, 0.02, abs(at - 0.04)) * 0.38))
    fine = noise(r, 340, 65)
    c *= (0.86 + 0.28 * cloud(r, 7, 40))[:, None]
    c *= (0.92 + 0.16 * noise(r, 540, 41))[:, None]
    # worn pale on the ridges, dark in the folds
    ridge = np.where(zone == 1, 0.05, cav[0] * 900 + cav[1] * 170)
    c *= 1 + (smooth(0.12, 0.8, ridge) * 0.24)[:, None]
    c *= 1 - (smooth(-0.10, -0.9, ridge) * 0.52)[:, None]
    line = np.zeros(len(p))
    raised = np.zeros(len(p))

    def seam(d, wide=0.0014):
        nonlocal line
        line = np.maximum(line, np.exp(-((d / wide) ** 2)))

    # placket and buttons, two breast pockets, yoke, cuffs, trouser seams
    chest = trunk & front & (zone != 1)
    low = chest & (r[:, 2] < 0.50)
    raised += smooth(0.0170, 0.0155, ax) * low * 0.0014
    for x in (-0.0165, 0.0165):
        seam(np.where(low, r[:, 0] - x, 1))
    seam(np.where(low, r[:, 0] - 0.0125, 1), 0.0008)
    for z in (0.455, 0.375, 0.295, 0.215, 0.135):
        d = np.hypot(r[:, 0], r[:, 2] - z)
        t = smooth(0.0060, 0.0050, d) * low * (1 - (z == 0.295))
        c = mix(c, (0.30, 0.28, 0.24), t)
        raised += t * 0.0014
        seam(np.where(low & (z != 0.295), d - 0.0066, 1), 0.0009)
    x, z = ax - 0.088, r[:, 2] - 0.415
    d = np.maximum(np.maximum(abs(x) - 0.042, abs(z) - 0.050), (-z - 0.050 + 0.35 * abs(x) - 0.004) * 0.94)
    inn = smooth(0.0008, -0.0008, d) * chest
    raised += inn * 0.0012
    c *= 1 + (inn * 0.05)[:, None]
    seam(np.where(chest, d + 0.0028, 1), 0.0010)
    seam(np.where(chest, d - 0.0004, 1), 0.0012)
    flap = chest & (d < 0) & (z > 0.018 + 0.010 * abs(x) / 0.042)
    raised += flap * 0.0010
    seam(np.where(chest & (d < 0), z - 0.018 - 0.010 * abs(x) / 0.042, 1), 0.0018)
    seam(np.where(trunk & (zone != 1), r[:, 2] - 0.545 - 0.10 * (ax - 0.1), 1))
    seam(np.where(trunk & ~front & (r[:, 2] < 0.545), abs(r[:, 0]) - 0.012, 1), 0.0010)
    seam(np.where(inarm, arm - 0.012, 1), 0.0016)
    seam(np.where(inarm & (r[:, 0] > 0), arm - 0.415, 1), 0.0012)
    seam(np.where(~legs, r[:, 2] - 0.052, 1), 0.0010)
    seam(np.where(legs, r[:, 1] - np.interp(r[:, 2], [-0.7, -0.3, 0.1], [0.0, -0.01, 0.0]), 1))
    seam(np.where(legs, r[:, 2] + 0.722, 1), 0.0011)
    crease = np.exp(-(((ax - np.interp(r[:, 2], [-0.75, -0.3, 0.1], [0.186, 0.152, 0.115])) / 0.006) ** 2)) * (legs & front)
    raised += crease * 0.0012
    c *= 1 - (line * 0.55)[:, None]
    h += raised - line * 0.0008
    # sweat, soot and dirt from the ground up
    knee = np.exp(-(((r[:, 2] + 0.31) / 0.075) ** 4)) * (legs & front)
    dirt = (
        smooth(-0.36, -0.78, r[:, 2]) * (0.25 + 1.0 * cloud(r, 13, 46))
        + knee * smooth(0.3, 0.65, cloud(r, 26, 47)) * 0.8
        + smooth(0.50, 0.78, cloud(r, 8, 48)) * 0.5
        + (inarm & (arm > 0.33)) * smooth(0.35, 0.7, cloud(r, 20, 49)) * 0.6
    )
    c = np.where(
        legs[:, None],
        mix(c, (0.33, 0.295, 0.245), np.clip(dirt * (0.7 + 0.6 * fine), 0, 1) * 0.55),
        c * (1 - (np.clip(dirt * (0.75 + 0.5 * fine), 0, 1) * 0.72)[:, None] * (1 - np.array([0.66, 0.56, 0.45]))),
    )
    c *= 1 - (smooth(0.48, 0.80, cloud(r, 9, 50)) * (0.7 + 0.6 * fine) * 0.50)[:, None]
    sweat = (
        smooth(0.55, 0.30, 0.5 * cloud(r, 24, 61) + np.linalg.norm((r - np.array([0, -0.06, 0.56])) * np.array([1, 0.6, 0.8]), axis=1) * 1.9) * trunk
    )
    c *= 1 - (sweat * 0.25)[:, None] * np.array([0.9, 1, 1.15])
    if look.ash:
        lie = smooth(0.15, 0.85, n[:, 2]) * (0.45 + 0.8 * cloud(r, 30, 83)) + smooth(0.52, 0.75, cloud(r, 15, 84)) * 0.55
        c = mix(c, (0.44, 0.43, 0.41), np.clip(lie * (0.6 + 0.8 * fine), 0, 1) * 0.62 * look.ash)
    if look.burned:
        scorch = smooth(0.62, 0.36, cloud(r, 17, 85) + smooth(0.10, -0.06, r[:, 0] - 0.05 + 0.25 * (r[:, 2] - 0.42)) * 0.6) * ~legs
        c = mix(c, (0.040, 0.036, 0.034), scorch * (0.7 + 0.35 * fine))
        h += scorch * (cloud(r, 95, 86, 2) - 0.5) * 0.0022
    # A little blood: down the open front, on the torn cuff, a few drops.
    grain = 0.5 * cloud(r * np.array([1, 1, 0.3]), 44, 52) + 0.5 * cloud(r, 120, 51, 3)
    down = 0.50 - r[:, 2]
    stain = (
        smooth(
            0.50, 0.10, (abs(r[:, 0] + 0.010) - 0.012 - 0.09 * np.clip(down, 0, 0.12)) / 0.055 + 1.6 * (grain - 0.5) + smooth(0.04, 0.24, down) * 1.2
        )
        * (front & trunk)
        * look.fed
    )
    stain = np.maximum(stain, smooth(0.56, 0.34, grain + smooth(0.335, 0.265, arm) * 0.7) * (r[:, 0] * look.hand > 0) * inarm)
    stain = np.maximum(
        stain, smooth(0.58, 0.36, grain + np.linalg.norm((r - np.array([0.070, -0.055, 0.605])) * np.array([1, 1, 0.8]), axis=1) * 5 - 0.22) * ~legs
    )
    stain = np.maximum(stain, smooth(0.84, 0.89, noise(r, 150, 66)) * smooth(0.52, 0.72, cloud(r, 9, 67) + 0.16 * front) * 0.75 * ~legs)
    stain *= np.where(zone == 1, 0.35, 1)
    c *= 1 - (stain * 0.92)[:, None] * (1 - np.array([0.50, 0.20, 0.17]) * (0.8 + 0.4 * fine)[:, None])
    c = mix(c, (0.085, 0.034, 0.03), stain * smooth(0.50, 0.72, cloud(r, 30, 56)) * 0.5)
    # a rip in the shirt, and one in the trousers
    for (at, way), long_, where in zip(look.rips, (0.034, 0.036), (chest, legs & front)):
        w = np.array(way) / np.hypot(*way)
        x, z = r[:, 0] - at[0], r[:, 2] - at[1]
        along = x * w[0] + z * w[1]
        off = -x * w[1] + z * w[0] + 0.004 * (noise(r, 110, 58) - 0.5)
        half = np.sqrt(np.clip(1 - (along / long_) ** 2, 0, 1)) * 0.0065
        t = smooth(0.001, -0.001, abs(off) - half) * (abs(along) < long_) * where
        c = mix(c, (0.055, 0.035, 0.032), t)
        h += -t * 0.003 + 0.0010 * np.exp(-(((abs(off) - half - 0.0015) / 0.0014) ** 2)) * (abs(along) < long_) * where
    c = np.where((np.isin(zone, (2, 5)) | lining)[:, None], c * 0.6, c)
    h += (noise(r, 360, 59) - 0.5) * 0.00035 + (cloud(r, 60, 60, 2) - 0.5) * 0.0011
    return c, h


def paint_boots(look, p, n, cav):
    global shift
    shift = look.shift
    floor = -0.825
    up = p[:, 2] - floor
    c = np.tile([0.165, 0.14, 0.12], (len(p), 1)) * (0.75 + 0.5 * cloud(p, 22, 70))[:, None]
    h = (cloud(p, 70, 71, 3) - 0.5) * 0.0012
    toe = smooth(-0.13, -0.19, p[:, 1])
    c = mix(c, (0.30, 0.275, 0.24), toe * smooth(0.4, 0.65, cloud(p, 30, 72)) * 0.7)
    seam = np.exp(-(((p[:, 1] + 0.125) / 0.0022) ** 2)) * (up > 0.015)
    c = mix(c, (0.05, 0.045, 0.04), seam * 0.8)
    h -= seam * 0.0014
    x = abs(p[:, 0]) - np.interp(p[:, 1], [-0.2, 0], [0.215, 0.19])
    lace = (p[:, 1] < -0.035) & (p[:, 1] > -0.12) & (n[:, 2] > 0.2)
    t = np.exp(-(((abs(np.sin(p[:, 1] * np.pi / 0.016))) / 0.35) ** 2)) * lace * smooth(0.024, 0.020, abs(x))
    c = mix(c, (0.27, 0.25, 0.21), t * 0.85)
    h += t * 0.0018
    sole = smooth(0.0145, 0.0125, up)
    c = mix(c, (0.075, 0.072, 0.07), sole)
    welt = np.exp(-(((up - 0.0165) / 0.0016) ** 2))
    c = mix(c, (0.30, 0.26, 0.20), welt * 0.45)
    h += sole * 0.003
    c = mix(c, (0.29, 0.25, 0.20), smooth(0.075, 0.0, up + 0.05 * (cloud(p, 28, 73) - 0.5)) * 0.62)
    return c, h
