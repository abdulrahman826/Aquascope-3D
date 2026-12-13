"""Builds the six component archetypes as GLB files, headless and reproducible:

  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b --factory-startup -P tools/blender/build_assets.py -- public/assets

Conventions (metres-agnostic world units, Blender Z-up exported as glTF Y-up):
- origin at the component's connection point; sizes match the placeholders in src/scene/placeholders.tsx;
- pump and flow meter: flow axis along +X (the app aligns it with the pipe);
- materials by name: "Tint" (recoloured by the app from data), "Trim" (steel), "Dark" (cast iron), "Concrete",
  "Water". No textures, no emission. The app merges meshes per material, so each archetype costs 2-4 draw calls.
Visual only; nothing here encodes engineering data.
"""
import math
import os
import sys

import bpy

out = sys.argv[sys.argv.index("--") + 1]
os.makedirs(out, exist_ok=True)

PALETTE = {
    "Tint": ((0.6, 0.65, 0.7), 0.25, 0.5),
    "Trim": ((0.56, 0.59, 0.62), 0.75, 0.38),
    "Dark": ((0.16, 0.18, 0.2), 0.55, 0.55),
    "Concrete": ((0.36, 0.37, 0.37), 0.0, 0.9),
    "Water": ((0.09, 0.22, 0.31), 0.0, 0.08),
}


def mat(name):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    rgb, metal, rough = PALETTE[name]
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Metallic"].default_value = metal
    b.inputs["Roughness"].default_value = rough
    return m


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def put(obj, name, smooth=True):
    obj.data.materials.clear()
    obj.data.materials.append(mat(name))
    if smooth:
        bpy.ops.object.shade_smooth()
    return obj


def cyl(r, depth, loc, m, rot=(0, 0, 0), v=24, smooth=True):
    bpy.ops.mesh.primitive_cylinder_add(vertices=v, radius=r, depth=depth, location=loc, rotation=rot)
    return put(bpy.context.object, m, smooth)


def box(size, loc, m, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.scale = size
    return put(o, m, smooth=False)


def ring(r_major, r_minor, loc, m, rot=(0, 0, 0), seg=32):
    bpy.ops.mesh.primitive_torus_add(major_radius=r_major, minor_radius=r_minor, major_segments=seg,
                                     minor_segments=6, location=loc, rotation=rot)
    return put(bpy.context.object, m)


def bolts(n, radius, z, m, size=0.05, axis="Z", x=0.0):
    for k in range(n):
        a = 2 * math.pi * k / n
        if axis == "Z":
            cyl(size, size * 1.2, (radius * math.cos(a), radius * math.sin(a), z), m, v=6, smooth=False)
        else:  # bolt circle on a flange facing X
            cyl(size, size * 1.2, (x, radius * math.cos(a), radius * math.sin(a) + z), m,
                rot=(0, math.pi / 2, 0), v=6, smooth=False)


def export(name):
    for o in bpy.context.scene.objects:
        if o.type == "MESH" and max(o.dimensions) > 0.3 and not o.name.startswith(("Torus", "Cone")):
            b = o.modifiers.new("b", "BEVEL")
            b.width, b.segments, b.limit_method = 0.02, 1, "ANGLE"
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, f"{name}.glb"), export_format="GLB", export_apply=True,
                              export_yup=True, export_materials="EXPORT", export_cameras=False,
                              export_lights=False, export_texcoords=False)
    dg = bpy.context.evaluated_depsgraph_get()
    tris = sum(len(o.evaluated_get(dg).data.loop_triangles) for o in bpy.context.scene.objects if o.type == "MESH")
    print(f"ASSET {name} triangles~{tris}")


RY = (0, math.pi / 2, 0)  # cylinder axis along X

# junction: direction-free buried-main fitting: body, bolted cover, base collar (pipes meet it from any side)
reset()
cyl(0.56, 0.46, (0, 0, 0), "Tint", v=28)
cyl(0.6, 0.08, (0, 0, -0.25), "Dark", v=28)
cyl(0.5, 0.07, (0, 0, 0.265), "Trim", v=28)
bolts(8, 0.42, 0.31, "Dark", size=0.035)
cyl(0.12, 0.1, (0, 0, 0.35), "Dark", v=12)
export("junction")

# reservoir: open concrete basin 3 x 2.2 x 0.9, water surface inside, steel coping; Tint = intake structure
reset()
box((3.0, 2.2, 0.12), (0, 0, 0.06), "Concrete")
for (sx, sy, x, y) in [(3.0, 0.14, 0, 1.03), (3.0, 0.14, 0, -1.03), (0.14, 2.2, 1.43, 0), (0.14, 2.2, -1.43, 0)]:
    box((sx, sy, 0.86), (x, y, 0.43), "Concrete")
box((2.74, 1.92, 0.04), (0, 0, 0.66), "Water")
for (sx, sy, x, y) in [(3.06, 0.18, 0, 1.03), (3.06, 0.18, 0, -1.03), (0.18, 2.2, 1.43, 0), (0.18, 2.2, -1.43, 0)]:
    box((sx, sy, 0.05), (x, y, 0.885), "Trim")
box((0.5, 0.5, 1.15), (1.2, 0.0, 0.575), "Tint")
box((0.56, 0.56, 0.06), (1.2, 0.0, 1.18), "Trim")
export("reservoir")

# tank: r 1.1, h 2.8; shell with stiffener rings, conical roof, base ring, ladder with cage hoops
reset()
cyl(1.1, 2.5, (0, 0, 1.25), "Tint", v=36)
for z in (0.62, 1.25, 1.88):
    ring(1.11, 0.03, (0, 0, z), "Trim", seg=36)
bpy.ops.mesh.primitive_cone_add(vertices=36, radius1=1.14, radius2=0.18, depth=0.36, location=(0, 0, 2.68))
put(bpy.context.object, "Trim")
cyl(0.2, 0.1, (0, 0, 2.9), "Dark", v=12)
cyl(1.18, 0.12, (0, 0, 0.06), "Dark", v=36)
for y in (-0.16, 0.16):
    cyl(0.025, 2.75, (1.2, y, 1.4), "Trim", v=6, smooth=False)
for k in range(9):
    cyl(0.018, 0.32, (1.2, 0, 0.3 + k * 0.3), "Trim", rot=(math.pi / 2, 0, 0), v=6, smooth=False)
export("tank")

# pump set, flow axis +X (suction -X, discharge +X): volute, flanges, coupling guard, motor with fins, baseplate
reset()
cyl(0.36, 0.32, (0.25, 0, 0), "Dark", rot=RY, v=28)          # volute casing
cyl(0.2, 0.3, (0.55, 0, 0), "Dark", rot=RY, v=20)            # discharge nozzle
cyl(0.29, 0.06, (0.7, 0, 0), "Trim", rot=RY, v=24)           # discharge flange
cyl(0.2, 0.3, (-0.05, 0, 0), "Dark", rot=RY, v=20)
box((0.3, 0.34, 0.3), (-0.3, 0, 0), "Trim")                  # coupling guard
cyl(0.3, 0.6, (-0.75, 0, 0), "Tint", rot=RY, v=28)           # motor
for k in range(6):
    ring(0.305, 0.022, (-0.98 + k * 0.09, 0, 0), "Tint", rot=RY, seg=28)
cyl(0.26, 0.08, (-1.08, 0, 0), "Trim", rot=RY, v=28)          # fan cowl
box((1.95, 0.72, 0.08), (-0.2, 0, -0.4), "Dark")             # baseplate
for x in (-0.75, 0.25):
    box((0.16, 0.5, 0.1), (x, 0, -0.31), "Dark")              # feet
export("pump")

# pressure sensor: mast from the fitting cover, isolation valve, transmitter with round gauge head
reset()
cyl(0.05, 1.3, (0, 0, 0.95), "Trim", v=10)
box((0.16, 0.16, 0.12), (0, 0, 0.5), "Dark")                 # isolation valve body
cyl(0.03, 0.22, (0.14, 0, 0.5), "Trim", rot=RY, v=8)         # valve handle stem
box((0.34, 0.26, 0.3), (0, 0, 1.68), "Tint")                 # transmitter housing
cyl(0.36, 0.16, (0, -0.2, 1.68), "Tint", rot=(math.pi / 2, 0, 0), v=28)   # gauge bezel
cyl(0.3, 0.02, (0, -0.285, 1.68), "Trim", rot=(math.pi / 2, 0, 0), v=28)  # dial face
box((0.5, 0.42, 0.03), (0, -0.05, 1.98), "Trim", rot=(0.12, 0, 0))        # sunshade
export("pressure_sensor")

# flow meter: flanged spool (axis +X), transmitter head on a neck
reset()
cyl(0.42, 0.9, (0, 0, 0), "Tint", rot=RY, v=28)
for x in (-0.5, 0.5):
    cyl(0.55, 0.1, (x, 0, 0), "Trim", rot=RY, v=28)
    bolts(8, 0.47, 0.0, "Dark", size=0.035, axis="X", x=x)
cyl(0.09, 0.4, (0, 0, 0.6), "Trim", v=12)
box((0.42, 0.32, 0.3), (0, 0, 0.92), "Tint")
cyl(0.13, 0.05, (0, -0.17, 0.95), "Trim", rot=(math.pi / 2, 0, 0), v=20)  # display window
export("flow_meter")

# elbow: 90-degree flanged bend for unit pipe radius (the app scales it uniformly by the pipe radius). Bend radius 2.5
# (= LAYOUT.bendRadii in src/scene/layout.ts). In the torus's XY plane the arc runs from (2.5, 0) heading +Y to
# (0, 2.5) heading -X; the app maps those ends onto the two pipe runs.
reset()
bpy.ops.mesh.primitive_torus_add(major_radius=2.5, minor_radius=1.06, major_segments=48, minor_segments=20,
                                 location=(0, 0, 0))
el = bpy.context.object
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="DESELECT")
bpy.ops.object.mode_set(mode="OBJECT")
for v in el.data.vertices:  # keep the quarter x>=0, y>=0
    v.select = v.co.x < -1e-4 or v.co.y < -1e-4
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.delete(type="VERT")
bpy.ops.object.mode_set(mode="OBJECT")
put(el, "Dark")
cyl(1.42, 0.22, (2.5, 0.11, 0), "Trim", rot=(math.pi / 2, 0, 0), v=32)   # flange at the +Y-heading end
cyl(1.42, 0.22, (0.11, 2.5, 0), "Trim", rot=(0, math.pi / 2, 0), v=32)   # flange at the -X-heading end
export("elbow")

# inspection chamber around a junction: open precast concrete chamber, inner 3 x 3, 2.0 deep, top at z = 0 (the app
# puts it at ground level), cast-iron frame on the rim and step irons on one wall
reset()
for (sx, sy, x, y) in [(3.4, 0.2, 0, 1.6), (3.4, 0.2, 0, -1.6), (0.2, 3.0, 1.6, 0), (0.2, 3.0, -1.6, 0)]:
    box((sx, sy, 2.0), (x, y, -1.0), "Concrete")
for (sx, sy, x, y) in [(3.6, 0.3, 0, 1.65), (3.6, 0.3, 0, -1.65), (0.3, 3.6, 1.65, 0), (0.3, 3.6, -1.65, 0)]:
    box((sx, sy, 0.1), (x, y, 0.05), "Dark")
for k in range(4):
    bpy.ops.mesh.primitive_torus_add(major_radius=0.14, minor_radius=0.025, major_segments=12, minor_segments=6,
                                     location=(0, -1.48, -0.3 - k * 0.38), rotation=(0, 0, 0))
    put(bpy.context.object, "Trim")
export("chamber")

# pump station: open concrete dry well (inner 4.4 x 3.0, 2.0 deep, top at z = 0 at ground level) with a guard rail on
# three sides and a control kiosk outside one wall; the pump stands on the floor inside and stays visible from above
reset()
for (sx, sy, x, y) in [(4.8, 0.2, 0, 1.6), (4.8, 0.2, 0, -1.6), (0.2, 3.0, 2.3, 0), (0.2, 3.0, -2.3, 0)]:
    box((sx, sy, 2.0), (x, y, -1.0), "Concrete")
box((4.4, 3.0, 0.15), (0, 0, -1.92), "Concrete")
for (sx, sy, x, y) in [(5.0, 0.3, 0, 1.65), (5.0, 0.3, 0, -1.65), (0.3, 3.6, 2.35, 0), (0.3, 3.6, -2.35, 0)]:
    box((sx, sy, 0.1), (x, y, 0.05), "Dark")
for x in (-2.2, -1.1, 0.0, 1.1, 2.2):
    cyl(0.03, 0.9, (x, 1.72, 0.45), "Trim", v=6, smooth=False)
box((4.5, 0.05, 0.05), (0, 1.72, 0.9), "Trim")
box((4.5, 0.05, 0.05), (0, 1.72, 0.5), "Trim")
box((1.0, 0.7, 1.5), (1.6, 2.5, 0.75), "Tint")          # control kiosk
box((1.1, 0.8, 0.08), (1.6, 2.5, 1.54), "Dark")
export("pump_house")
