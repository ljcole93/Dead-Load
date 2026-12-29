"""The bones the dead share, and turning about a line. Needs nothing of Blender's."""

import math

import numpy as np


BONES = {  # name: parent, joint it turns about, the MakeHuman bones it stands in for
    'hips': (None, 'root____head', ['root', 'pelvis.L', 'pelvis.R']),
    'belly': ('hips', 'spine05____tail', ['spine05', 'spine04']),
    'chest': ('belly', 'spine03____tail', ['spine03', 'spine02', 'spine01', 'breast.L', 'breast.R']),
    'neck': ('chest', 'neck01____head', ['neck01', 'neck02']),
    'head': ('neck', 'head____head', ['neck03', 'head', 'HEAD']),
    'jaw': ('head', 'jaw____head', ['JAW']),
}
for s in 'LR':
    BONES.update(
        {
            f'collar{s}': ('chest', f'clavicle.{s}____head', [f'clavicle.{s}', f'shoulder01.{s}']),
            f'arm{s}': (f'collar{s}', f'upperarm01.{s}____head', [f'upperarm01.{s}', f'upperarm02.{s}']),
            f'forearm{s}': (f'arm{s}', f'lowerarm01.{s}____head', [f'lowerarm01.{s}', f'lowerarm02.{s}']),
            f'hand{s}': (f'forearm{s}', f'wrist.{s}____head', [f'wrist.{s}', 'FINGERS' + s]),
            f'thigh{s}': ('hips', f'upperleg01.{s}____head', [f'upperleg01.{s}', f'upperleg02.{s}']),
            f'shin{s}': (f'thigh{s}', f'lowerleg01.{s}____head', [f'lowerleg01.{s}', f'lowerleg02.{s}']),
            f'foot{s}': (f'shin{s}', f'foot.{s}____head', [f'foot.{s}', 'TOES' + s]),
        }
    )
NAMES = list(BONES)


def rotation(axis, angle):
    a = axis / np.linalg.norm(axis)
    c, s = math.cos(angle), math.sin(angle)
    x, y, z = a
    return np.array(
        [
            [c + x * x * (1 - c), x * y * (1 - c) - z * s, x * z * (1 - c) + y * s],
            [y * x * (1 - c) + z * s, c + y * y * (1 - c), y * z * (1 - c) - x * s],
            [z * x * (1 - c) - y * s, z * y * (1 - c) + x * s, c + z * z * (1 - c)],
        ]
    )
