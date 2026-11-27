#!/usr/bin/env python3
"""Generate an interpreted, fully round ceramic Paradigma effigy.

The drawing is a style reference. Hidden anatomy is a sculptural interpretation,
not a reconstruction. The face, neck and triangular shoulder mass form a smooth
implicit solid. Hair is a carved cap with swept tapered locks. Sunglasses use
closed polygonal frame rings and curved temples rather than a graphic plane.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
from scipy.interpolate import CubicSpline, PchipInterpolator
from skimage.measure import marching_cubes
import trimesh
from shapely.geometry import Polygon

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "src/assets/models"


def smooth_min(a, b, k=0.08):
    h = np.maximum(k - np.abs(a - b), 0.0) / k
    return np.minimum(a, b) - h * h * k * 0.25


def ellipsoid(x, y, z, center, radii):
    px, py, pz = (x-center[0])/radii[0], (y-center[1])/radii[1], (z-center[2])/radii[2]
    k0 = np.sqrt(px*px + py*py + pz*pz)
    k1 = np.sqrt((px/radii[0])**2 + (py/radii[1])**2 + (pz/radii[2])**2)
    return np.where(k1 > 1e-8, k0*(k0-1)/np.maximum(k1, 1e-8), -min(radii))


def capsule(x, y, z, a, b, radius):
    ax, ay, az = x-a[0], y-a[1], z-a[2]
    bx, by, bz = b[0]-a[0], b[1]-a[1], b[2]-a[2]
    t = np.clip((ax*bx + ay*by + az*bz)/(bx*bx+by*by+bz*bz), 0, 1)
    return np.sqrt((ax-t*bx)**2+(ay-t*by)**2+(az-t*bz)**2)-radius


def loft(x, y, z, rings, exponent=2.0):
    """Continuous closed variable elliptical/superelliptical cross section."""
    data = np.asarray(rings, np.float32)
    clipped_y = np.clip(y, data[0, 0], data[-1, 0])
    rx = PchipInterpolator(data[:, 0], data[:, 1])(clipped_y).astype(np.float32)
    front = PchipInterpolator(data[:, 0], data[:, 2])(clipped_y).astype(np.float32)
    rear = PchipInterpolator(data[:, 0], data[:, 3])(clipped_y).astype(np.float32)
    center_z = PchipInterpolator(data[:, 0], data[:, 4])(clipped_y).astype(np.float32)
    dz = z-center_z
    rz = np.where(dz > 0, front, rear)
    radial = ((np.abs(x)/rx)**exponent+(np.abs(dz)/rz)**exponent)**(1/exponent)-1
    distance = radial*np.minimum(rx, rz)
    return np.maximum(distance, np.maximum(data[0,0]-y, y-data[-1,0])).astype(np.float32)


def skin_field(x, y, z):
    # The changing cross sections produce a chin, angular jaw and quieter temples.
    head = loft(x, y, z, [
        (1.29,.08,.10,.10,.015), (1.36,.23,.29,.23,.015),
        (1.45,.34,.38,.30,.005), (1.62,.43,.40,.38,-.01),
        (1.84,.49,.39,.44,-.025), (2.05,.51,.39,.47,-.025),
        (2.28,.50,.38,.47,-.035), (2.48,.46,.35,.44,-.04),
        (2.67,.35,.27,.34,-.055), (2.79,.15,.15,.17,-.06),
        (2.82,.025,.025,.025,-.06),
    ], exponent=2.6)
    neck = ellipsoid(x,y,z,(0,1.23,-.055),(.285,.47,.285))
    shoulders = loft(x,y,z,[
        (0.00,.035,.045,.045,-.015), (.09,.15,.12,.12,-.015),
        (.27,.37,.23,.23,-.015), (.48,.64,.32,.32,-.015),
        (.72,.92,.40,.40,-.025), (.84,1.04,.40,.40,-.035),
        (.94,.91,.35,.35,-.045), (1.04,.59,.29,.29,-.05),
        (1.10,.31,.245,.245,-.055), (1.13,.24,.22,.22,-.055),
    ], exponent=3.0)
    d = smooth_min(smooth_min(head,neck,.13),shoulders,.11)
    # Cheek planes merge into the main surface rather than floating primitives.
    for sign in [-1,1]:
        d = smooth_min(d,ellipsoid(x,y,z,(sign*.245,1.91,.286),(.22,.23,.16)),.095)
        d = smooth_min(d,ellipsoid(x,y,z,(sign*.515,2.00,-.015),(.085,.18,.115)),.04)
    # A shaped nasal bridge, narrow tip and subtle alar wings establish profile.
    d = smooth_min(d,capsule(x,y,z,(0,2.225,.305),(0,1.995,.535),.068),.065)
    d = smooth_min(d,ellipsoid(x,y,z,(0,1.97,.545),(.083,.083,.108)),.05)
    for sign in [-1,1]:
        d = smooth_min(d,ellipsoid(x,y,z,(sign*.067,1.925,.485),(.048,.043,.071)),.032)
    d = smooth_min(d,ellipsoid(x,y,z,(0,1.695,.38),(.152,.032,.065)),.028)
    d = smooth_min(d,ellipsoid(x,y,z,(0,1.465,.29),(.245,.12,.145)),.065)
    # A small mouth incision and ear relief avoid an anonymous blank head.
    mouth = capsule(x,y,z,(-.115,1.693,.437),(.115,1.693,.437),.012)
    d = np.maximum(d,-mouth)
    for sign in [-1,1]:
        ear = ellipsoid(x,y,z,(sign*.565,2.005,.055),(.026,.105,.054))
        d = np.maximum(d,-ear)
        nostril = ellipsoid(x,y,z,(sign*.053,1.913,.568),(.021,.015,.020))
        d = np.maximum(d,-nostril)
    return d


def hair_field(x,y,z):
    cap = ellipsoid(x,y,z,(-.025,2.08,-.09),(.645,.945,.615))
    # The opening exposes the forehead, face and jaw while leaving full rear hair.
    # Keep the opening open below the temples. An elliptical bottom would leave
    # a thin hair ring around the jaw, visually resembling a serrated seam.
    upper_delta=np.maximum(y-2.0,0)
    # The generous cut places the cap rim behind the swept locks and outside
    # the visible face. A tight opening creates a thin contour ridge on forehead.
    opening = np.maximum((np.sqrt((x/.68)**2+(upper_delta/.90)**2)-1)*.68,.105-z)
    d = np.maximum(cap,-opening)
    # Gentle continuous fluting reads as carved hair on the back of the bust.
    phi = np.arctan2(z+.09,x+.025)
    back = np.clip((.20-z)/.22,0,1)
    d += .014*back*np.maximum(0,np.sin(phi*15+(y-1.1)*2.0))**4
    return d


def sculpture_field(x,y,z):
    # One implicit ceramic solid makes the skin/cap junction a genuine smooth
    # union. There are no overlapping near-coplanar meshes along the face edge.
    return smooth_min(skin_field(x,y,z),hair_field(x,y,z),.045)


def implicit_mesh(field, spacing=.022):
    lower = np.array([-1.11,-.05,-.78], np.float32)
    upper = np.array([1.11,3.10,.89], np.float32)
    axes = [np.arange(a,b+spacing,spacing,dtype=np.float32) for a,b in zip(lower,upper)]
    x,y,z = np.meshgrid(*axes,indexing='ij',sparse=True)
    values = field(x,y,z)
    vertices, faces, _, _ = marching_cubes(values,level=0,spacing=(spacing,)*3,allow_degenerate=False)
    vertices += lower
    mesh = trimesh.Trimesh(vertices=vertices,faces=faces,process=True)
    trimesh.smoothing.filter_taubin(mesh,lamb=.42,nu=.46,iterations=5)
    mesh.fix_normals()
    return mesh


def sweep(points, width=.08, depth=.04, sections=56, sides=12, taper=True, guide=(0,0,1)):
    """Closed leaf-like swept lock or rounded glasses temple."""
    points = np.asarray(points,float)
    parameter = np.r_[0,np.cumsum(np.linalg.norm(np.diff(points,axis=0),axis=1))]
    parameter /= parameter[-1]
    spline = CubicSpline(parameter,points,axis=0,bc_type='natural')
    t = np.linspace(0,1,sections)
    centers = spline(t)
    tangents = spline(t,1)
    tangents /= np.linalg.norm(tangents,axis=1)[:,None]
    guides = np.broadcast_to(np.array(guide,float),(sections,3)).copy()
    normal = guides-np.sum(guides*tangents,axis=1)[:,None]*tangents
    lengths = np.linalg.norm(normal,axis=1)
    for i in np.where(lengths < .01)[0]:
        g=np.array([0,1,0.]) if abs(tangents[i,1]) < .9 else np.array([1,0,0.])
        normal[i]=g-np.dot(g,tangents[i])*tangents[i]
    normal /= np.linalg.norm(normal,axis=1)[:,None]
    across = np.cross(tangents,normal)
    envelope = .08+.92*np.sin(np.pi*t)**.6 if taper else np.ones(sections)
    theta=np.arange(sides)*2*np.pi/sides
    rings=centers[:,None,:] + across[:,None,:]*(np.cos(theta)[None,:,None]*width*envelope[:,None,None]) + normal[:,None,:]*(np.sin(theta)[None,:,None]*depth*envelope[:,None,None])
    vertices=list(rings.reshape(-1,3))
    vertices.extend([centers[0],centers[-1]])
    faces=[]
    for i in range(sections-1):
        for j in range(sides):
            a=i*sides+j; b=i*sides+(j+1)%sides; c=(i+1)*sides+j; d=(i+1)*sides+(j+1)%sides
            faces.extend([(a,b,c),(b,d,c)])
    first,last=len(vertices)-2,len(vertices)-1
    for j in range(sides):
        faces.extend([(first,(j+1)%sides,j),(last,(sections-1)*sides+j,(sections-1)*sides+(j+1)%sides)])
    mesh=trimesh.Trimesh(vertices=np.array(vertices),faces=np.array(faces),process=True)
    mesh.fix_normals()
    return mesh


def glasses_ring(sign):
    xy=np.array([[.055,2.215],[.525,2.215],[.57,2.13],[.435,1.985],[.15,1.985],[.055,2.065]])
    xy[:,0] *= sign
    polygon=Polygon(xy)
    if not polygon.exterior.is_ccw:
        polygon=Polygon(list(polygon.exterior.coords)[::-1])
    inset=polygon.buffer(-.046,join_style=2)
    ring=Polygon(polygon.exterior.coords,[inset.exterior.coords])
    mesh=trimesh.creation.extrude_polygon(ring,height=.062,engine='earcut')
    mesh.vertices[:,2] += .505-.10*(mesh.vertices[:,0]/.58)**2
    mesh.fix_normals()
    lens=trimesh.creation.extrude_polygon(inset.buffer(.002,join_style=2),height=.008,engine='earcut')
    lens.vertices[:,2] += .527-.10*(lens.vertices[:,0]/.58)**2
    return mesh,lens


def material(name,rgba,roughness=.6,metallic=0.0,alpha='OPAQUE'):
    return trimesh.visual.material.PBRMaterial(name=name,baseColorFactor=np.array(rgba,dtype=np.uint8),metallicFactor=metallic,roughnessFactor=roughness,alphaMode=alpha,doubleSided=False)


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--spacing',type=float,default=.022)
    args=parser.parse_args()
    OUTPUT.mkdir(parents=True,exist_ok=True)
    ceramic=material('White ceramic',[229,227,220,255],.63)
    hair_material=material('Carved ivory hair',[218,216,207,255],.72)
    charcoal=material('Charcoal sunglass frames',[22,24,27,255],.28,.08)
    smoke=material('Smoked lenses',[27,31,35,210],.18,.05,'BLEND')
    parts=[]
    def add(name,mesh,mat):
        mesh.visual=trimesh.visual.TextureVisuals(material=mat)
        parts.append((name,mesh))
        print(f'{name}: {len(mesh.vertices):,} vertices / {len(mesh.faces):,} faces',flush=True)
    add('Continuous ceramic effigy and carved hair',implicit_mesh(sculpture_field,args.spacing),ceramic)
    # Broad, overlapping swept locks follow the silhouette and crest of the icon.
    locks=[
        ([[-.58,2.32,.24],[-.48,2.58,.38],[-.17,2.76,.43],[.18,2.79,.40],[.49,2.58,.30]],.072,.034),
        ([[-.55,2.49,.12],[-.42,2.77,.26],[-.10,2.94,.27],[.25,2.92,.19],[.53,2.66,.12]],.075,.038),
        ([[-.38,2.72,-.08],[-.19,2.94,-.07],[.12,3.00,-.08],[.42,2.82,-.14],[.58,2.52,-.23]],.068,.036),
        ([[-.57,2.26,.26],[-.51,2.46,.36],[-.34,2.59,.39]],.065,.028),
        ([[-.61,2.04,.19],[-.59,2.25,.28],[-.47,2.38,.31]],.063,.029),
        ([[-.63,1.83,.12],[-.63,2.02,.21],[-.54,2.15,.25]],.059,.028),
        ([[.51,2.56,.21],[.60,2.40,.21],[.59,2.23,.18]],.059,.028),
        ([[.60,2.22,.15],[.63,2.07,.12],[.61,1.93,.09]],.055,.027),
        ([[-.51,1.70,-.32],[-.57,1.53,-.27],[-.57,1.34,-.17],[-.45,1.20,-.10]],.068,.032),
        ([[.51,1.70,-.32],[.57,1.53,-.27],[.57,1.34,-.17],[.45,1.20,-.10]],.068,.032),
    ]
    for i,(points,width,depth) in enumerate(locks):
        add(f'Swept sculptural lock {i+1}',sweep(points,width,depth),hair_material)
    # Small carved comma curls break the helmet silhouette into a restrained
    # classical wreath. Their roots sink into the continuous cap, with tapered tips.
    for sign in [-1,1]:
        for level,cy in enumerate([2.09,1.88,1.67,1.45]):
            t=np.linspace(0,1,9)
            phi=np.linspace(-.50*np.pi,.60*np.pi,9)
            radius=.072*(1-.32*t)
            cx=sign*np.interp(cy,[1.45,1.67,1.88,2.09],[.43,.48,.52,.54])
            # Sink roots into the cap and use a shorter comma arc. The outside
            # ridge remains visible while the curl no longer reads as jewelry.
            points=np.c_[cx+sign*radius*np.cos(phi),cy+.095*np.sin(phi),.065+.045*np.sin(np.pi*t)]
            add(f'Carved side curl {sign:+d} {level+1}',sweep(points,.043,.026,sections=42,sides=12,taper=True),hair_material)
    for sign,label in [(-1,'Left'),(1,'Right')]:
        ring,lens=glasses_ring(sign)
        add(label+' angular frame',ring,charcoal)
        add(label+' inset smoked lens',lens,smoke)
        points=[[sign*.535,2.16,.43],[sign*.592,2.16,.23],[sign*.612,2.13,-.02],[sign*.58,2.04,-.17]]
        add(label+' curved temple',sweep(points,.027,.024,sections=36,sides=10,taper=False,guide=(0,1,0)),charcoal)
    add('Raised sunglass bridge',sweep([[-.072,2.145,.55],[0,2.186,.574],[.072,2.145,.55]],.028,.028,sections=28,sides=12,taper=False,guide=(0,0,1)),charcoal)

    bounds=np.array([mesh.bounds for _,mesh in parts])
    minimum=bounds[:,0,:].min(axis=0); maximum=bounds[:,1,:].max(axis=0)
    center=(minimum+maximum)/2
    scale=3.0/(maximum[1]-minimum[1])
    scene=trimesh.Scene()
    descriptions=[]
    for name,mesh in parts:
        mesh.vertices=(mesh.vertices-center)*scale
        if not np.isfinite(mesh.vertices).all(): raise ValueError(name+' contains nonfinite geometry')
        # Force smooth per-vertex normals into the glTF accessor.
        _=mesh.vertex_normals
        scene.add_geometry(mesh,node_name=name,geom_name=name)
        descriptions.append({'name':name,'vertices':len(mesh.vertices),'faces':len(mesh.faces),'watertight':bool(mesh.is_watertight),'bounds':mesh.bounds.tolist()})
    total_faces=sum(x['faces'] for x in descriptions)
    if total_faces>150_000: raise ValueError(f'Face budget exceeded: {total_faces}')
    glb=scene.export(file_type='glb')
    temporary=OUTPUT/'paradigma-bust.glb.tmp'
    temporary.write_bytes(glb)
    temporary.replace(OUTPUT/'paradigma-bust.glb')
    # Carry color directly on OBJ vertices so the companion file is self-contained
    # and does not reference an undelivered material.mtl sidecar.
    obj_parts=[]
    for _,mesh in parts:
        obj_mesh=mesh.copy()
        rgba=np.asarray(mesh.visual.material.baseColorFactor,dtype=np.uint8)
        obj_mesh.visual=trimesh.visual.ColorVisuals(mesh=obj_mesh,vertex_colors=np.tile(rgba,(len(obj_mesh.vertices),1)))
        obj_parts.append(obj_mesh)
    (OUTPUT/'paradigma-bust.obj').write_text(trimesh.util.concatenate(obj_parts).export(file_type='obj',include_color=True,include_texture=False,include_normals=True))
    metadata={'name':'Paradigma · interpreted sculptural bust','version':4,'coordinateSystem':'Y up; face looks toward +Z','interpretation':'Full round sculpture inspired by the supplied icon. Rear anatomy is an interpretation, not a reconstruction from hidden image data.','sourceReference':'../paradigma.svg','height':3.0,'bounds':scene.bounds.tolist(),'faces':total_faces,'vertices':sum(x['vertices'] for x in descriptions),'glbBytes':len(glb),'parts':descriptions}
    (OUTPUT/'paradigma-bust.json').write_text(json.dumps(metadata,ensure_ascii=False,indent=2)+'\n')
    print(json.dumps({k:metadata[k] for k in ['faces','vertices','glbBytes','bounds']},indent=2),flush=True)


if __name__=='__main__':
    main()
