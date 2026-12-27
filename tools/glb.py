"""Writes skinned meshes to one .glb file. Bones have no turn of their own at rest, so turning one about x, y or z
in the game means the animal's own right, up and forward."""
import json
import struct

import numpy as np

F32, U16, U8 = 5126, 5123, 5121


class Glb:
    def __init__(self):
        self.blob, self.views, self.accessors, self.nodes, self.meshes, self.skins, self.scene = b'', [], [], [], [], [], []

    def data(self, array, kind, component, target=None, normalized=False, limits=False):
        raw = array.tobytes()
        view = {'buffer': 0, 'byteOffset': len(self.blob), 'byteLength': len(raw)}
        if target:
            view['target'] = target
        self.blob += raw + b'\0' * (-len(raw) % 4)
        self.views.append(view)
        accessor = {'bufferView': len(self.views) - 1, 'componentType': component, 'count': len(array), 'type': kind}
        if normalized:
            accessor['normalized'] = True
        if limits:
            accessor['min'], accessor['max'] = array.min(0).tolist(), array.max(0).tolist()
        self.accessors.append(accessor)
        return len(self.accessors) - 1

    def add(self, name, bones, parents, pos, normal, uv, index, joints, share):
        order = list(bones)
        first = len(self.nodes) + 1
        ids = {bone: first + i for i, bone in enumerate(order)}
        root = {'name': name, 'children': [ids[b] for b in order if parents[b] is None] + [first + len(order)]}
        self.nodes.append(root)
        self.scene.append(len(self.nodes) - 1)
        for bone in order:
            parent = parents[bone]
            offset = bones[bone] - (bones[parent] if parent else 0)
            node = {'name': f'{name}_{bone}', 'translation': [round(float(v), 5) for v in offset]}
            kids = [ids[b] for b in order if parents[b] == bone]
            if kids:
                node['children'] = kids
            self.nodes.append(node)
        inverse = np.tile(np.eye(4, dtype=np.float32), (len(order), 1, 1))
        for i, bone in enumerate(order):
            inverse[i, 3, :3] = -bones[bone]  # column-major
        self.skins.append({'joints': [ids[b] for b in order], 'inverseBindMatrices': self.data(inverse.reshape(-1, 16), 'MAT4', F32)})
        share8 = np.floor(share * 255 + 0.5).astype(np.int32)
        share8[:, 0] += 255 - share8.sum(1)
        n8 = np.zeros((len(normal), 4), np.int8)
        n8[:, :3] = np.clip(np.round(normal * 127), -127, 127)
        attributes = {
            'POSITION': self.data(pos.astype(np.float32), 'VEC3', F32, 34962, limits=True),
            'NORMAL': self.data(n8, 'VEC3', 5120, 34962, True),
            'TEXCOORD_0': self.data(np.clip(np.round(uv * 65535), 0, 65535).astype(np.uint16), 'VEC2', U16, 34962, True),
            'JOINTS_0': self.data(joints.astype(np.uint8), 'VEC4', U8, 34962),
            'WEIGHTS_0': self.data(share8.astype(np.uint8), 'VEC4', U8, 34962, True),
        }
        # Four-byte steps, as the format asks.
        self.views[self.accessors[attributes['NORMAL']]['bufferView']]['byteStride'] = 4
        self.meshes.append({'name': name, 'primitives': [{'attributes': attributes, 'indices': self.data(index.astype(np.uint16).reshape(-1), 'SCALAR', U16, 34963)}]})
        self.nodes.append({'name': f'{name}_mesh', 'mesh': len(self.meshes) - 1, 'skin': len(self.skins) - 1})

    def save(self, path):
        doc = {'asset': {'version': '2.0', 'generator': 'two-currents tools/gen_animals.py'}, 'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization'], 'scene': 0, 'scenes': [{'nodes': self.scene}],
               'nodes': self.nodes, 'meshes': self.meshes, 'skins': self.skins, 'accessors': self.accessors, 'bufferViews': self.views, 'buffers': [{'byteLength': len(self.blob)}]}
        text = json.dumps(doc, separators=(',', ':')).encode()
        text += b' ' * (-len(text) % 4)
        with open(path, 'wb') as out:
            out.write(struct.pack('<III', 0x46546C67, 2, 28 + len(text) + len(self.blob)))
            out.write(struct.pack('<II', len(text), 0x4E4F534A) + text)
            out.write(struct.pack('<II', len(self.blob), 0x004E4942) + self.blob)
