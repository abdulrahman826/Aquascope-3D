"""Builds the six component archetypes as GLB files, headless and reproducible:

  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b --factory-startup -P tools/blender/build_assets.py -- public/assets

Each model matches its placeholder's size and origin (src/scene/placeholders.tsx; Blender Z-up becomes glTF Y-up) and uses
two materials: "Tint" (recoloured by the app from data) and "Trim" (neutral metal). Plain geometry, no textures, no
emission: modest triangle counts for an RTX 3050-class GPU. Visual only; nothing here encodes engineering data.
"""
import math
import os
import sys

import bpy

out = sys.argv[sys.argv.index("--") + 1]
os.makedirs(out, exist_ok=True)


def mat(name, rgb, metal, rough):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Metallic"].default_value = metal
    b.inputs["Roughness"].default_value = rough
    return m


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    return mat("Tint", (0.6, 0.65, 0.7), 0.1, 0.6), mat("Trim", (0.55, 0.57, 0.6), 0.6, 0.4)


def put(obj, m):
    obj.data.materials.clear()
    obj.data.materials.append(m)
    bpy.ops.object.shade_smooth() if obj.type == "MESH" else None
    return obj


def cyl(r, depth, loc, m, rot=(0, 0, 0), v=24):
    bpy.ops.mesh.primitive_cylinder_add(vertices=v, radius=r, depth=depth, location=loc, rotation=rot)
    return put(bpy.context.object, m)


def box(size, loc, m):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.object
    o.scale = size
    return put(o, m)


def bevel_all(width=0.04):
    for o in bpy.context.scene.objects:
        if o.type == "MESH":
            mod = o.modifiers.new("b", "BEVEL")
            mod.width, mod.segments, mod.limit_method = width, 2, "ANGLE"


def export(name):
    bevel_all()
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, f"{name}.glb"), export_format="GLB", export_apply=True,
                              export_yup=True, export_materials="EXPORT", export_cameras=False, export_lights=False)
    tris = sum(len(o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.loop_triangles)
               for o in bpy.context.scene.objects if o.type == "MESH")
    print(f"ASSET {name} triangles~{tris}")


RX = (math.pi / 2, 0, 0)  # axis along Blender Y (glTF -Z)
RY = (0, math.pi / 2, 0)  # axis along Blender X

# junction: squat hub (r 0.6, h 0.6) with a top cap and four stub flanges
T, M = reset()
cyl(0.6, 0.5, (0, 0, 0), T)
cyl(0.42, 0.12, (0, 0, 0.3), M)
for a in range(4):
    x, y = 0.62 * math.cos(a * math.pi / 2), 0.62 * math.sin(a * math.pi / 2)
    cyl(0.2, 0.08, (x, y, 0), M, rot=(0, math.pi / 2, a * math.pi / 2), v=16)
export("junction")

# reservoir: open basin 3 × 2.2 × 0.9 with a rim; origin at its base
T, M = reset()
box((3, 2.2, 0.75), (0, 0, 0.375), T)
box((3.1, 2.3, 0.12), (0, 0, 0.84), M)
box((2.7, 1.9, 0.05), (0, 0, 0.78), mat("Water", (0.16, 0.3, 0.42), 0.0, 0.15))
export("reservoir")

# tank: elevated cylinder r 1.1, h 2.8 with a dome roof, base ring and ladder rail
T, M = reset()
cyl(1.1, 2.5, (0, 0, 1.25), T, v=32)
bpy.ops.mesh.primitive_uv_sphere_add(radius=1.1, location=(0, 0, 2.5), segments=32, ring_count=8)
roof = put(bpy.context.object, M)
roof.scale = (1, 1, 0.27)
cyl(1.16, 0.12, (0, 0, 0.06), M, v=32)
cyl(0.03, 2.6, (1.14, 0, 1.3), M, v=8)
export("tank")

# pump: motor body + volute + base plate, ~1.1 × 0.8 × 0.8, centred on the pipe axis
T, M = reset()
cyl(0.32, 0.7, (-0.18, 0, 0), T, rot=RY, v=24)
cyl(0.38, 0.3, (0.32, 0, 0), T, rot=RY, v=24)
cyl(0.3, 0.25, (0, 0.5, 0), M, rot=RX, v=16)  # outlet flange towards +Z in glTF, as the placeholder
box((1.1, 0.7, 0.08), (0, 0, -0.38), M)
export("pump")

# pressure sensor: mast (1.4) and gauge head (r 0.75) above the junction, origin at the junction centre
T, M = reset()
cyl(0.08, 1.4, (0, 0, 1.0), M, v=10)
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.62, location=(0, 0, 1.85), segments=24, ring_count=12)
put(bpy.context.object, T)
cyl(0.66, 0.14, (0, 0, 1.85), M, rot=RX, v=28)
export("pressure_sensor")

# flow meter: ring collar around the pipe (torus r 0.9 / 0.2) with a small transmitter box
T, M = reset()
bpy.ops.mesh.primitive_torus_add(major_radius=0.9, minor_radius=0.2, major_segments=32, minor_segments=12,
                                 rotation=(0, math.pi / 2, 0))
put(bpy.context.object, T)
box((0.3, 0.3, 0.3), (0, 0, 1.2), M)
export("flow_meter")
