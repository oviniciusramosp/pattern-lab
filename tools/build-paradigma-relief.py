#!/usr/bin/env python3
"""Build a closed, softly inflated logo relief from the original SVG contours.

Run with the isolated modeling runtime. SVG negative spaces remain actual holes;
front and back are sculpted surfaces, not a textured plane or a depth-card image.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import tempfile

import numpy as np
import shapely
from shapely.geometry import Polygon, MultiPolygon, GeometryCollection
from shapely.ops import unary_union
from svgpathtools import svg2paths2, CubicBezier, Line
import trimesh
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import spsolve


def point_line_distance(point: complex, start: complex, end: complex) -> float:
    direction = end - start
    if abs(direction) < 1e-14:
        return abs(point - start)
    t = np.clip(((point - start) * direction.conjugate()).real / abs(direction) ** 2, 0, 1)
    return abs(point - (start + t * direction))


def flatten_cubic(points: tuple[complex, ...], tolerance: float, output: list[complex], depth: int = 0) -> None:
    p0, p1, p2, p3 = points
    error = max(point_line_distance(p1, p0, p3), point_line_distance(p2, p0, p3))
    if error <= tolerance or depth >= 18:
        output.append(p3)
        return
    a, b, c = (p0 + p1) / 2, (p1 + p2) / 2, (p2 + p3) / 2
    d, e = (a + b) / 2, (b + c) / 2
    middle = (d + e) / 2
    flatten_cubic((p0, a, d, middle), tolerance, output, depth + 1)
    flatten_cubic((middle, e, c, p3), tolerance, output, depth + 1)


def polygon_only(geometry):
    if isinstance(geometry, (Polygon, MultiPolygon)):
        return geometry
    if isinstance(geometry, GeometryCollection):
        return unary_union([polygon_only(part) for part in geometry.geoms if isinstance(part, (Polygon, MultiPolygon, GeometryCollection))])
    return Polygon()


def load_logo(svg: Path, tolerance: float):
    paths, attributes, svg_attributes = svg2paths2(str(svg))
    geometries = []
    details = []
    for index, (path, attrs) in enumerate(zip(paths, attributes), 1):
        contours = []
        for subpath in path.continuous_subpaths():
            coordinates = [subpath.start]
            for segment in subpath:
                if isinstance(segment, CubicBezier):
                    flatten_cubic((segment.start, segment.control1, segment.control2, segment.end), tolerance, coordinates)
                elif isinstance(segment, Line):
                    coordinates.append(segment.end)
                else:
                    # Not used by this source, but keep a bounded fallback for a
                    # future SVG revision with arcs or quadratic segments.
                    divisions = max(2, math.ceil(segment.length() / max(tolerance, 0.1)))
                    coordinates.extend(segment.point(t) for t in np.linspace(0, 1, divisions + 1)[1:])
            points = np.array([[point.real, point.imag] for point in coordinates])
            geometry = polygon_only(shapely.make_valid(Polygon(points)))
            if not geometry.is_empty:
                contours.append(geometry.simplify(tolerance / 3, preserve_topology=True))
        if attrs.get("fill-rule") == "evenodd":
            geometry = Polygon()
            for contour in contours:
                geometry = geometry.symmetric_difference(contour)
        else:
            # All non-compound paths in the supplied SVG have one filled contour.
            geometry = unary_union(contours)
        geometry = polygon_only(shapely.make_valid(geometry))
        if geometry.is_empty or geometry.area <= 0:
            raise ValueError(f"SVG path {index} lost its filled area")
        geometries.append(geometry)
        details.append({"path": index, "contours": len(contours), "fill_rule": attrs.get("fill-rule", "nonzero"), "area_svg_px2": geometry.area, "bounds_svg_px": list(geometry.bounds)})
    logo = polygon_only(shapely.make_valid(unary_union(geometries)))
    if logo.is_empty or not logo.is_valid:
        raise ValueError("SVG union did not produce a valid polygonal logo")
    polygons = [logo] if isinstance(logo, Polygon) else list(logo.geoms)
    # A traced outline contains an almost-collinear triangular micro-void
    # (~.0016 SVG px²), far below flattening tolerance. Removing only these
    # sub-tolerance holes avoids a native triangulator robustness failure.
    polygons = [Polygon(polygon.exterior, [ring for ring in polygon.interiors if Polygon(ring).area >= tolerance ** 2]) for polygon in polygons]
    logo = unary_union(polygons)
    polygons.sort(key=lambda polygon: (-polygon.area, *polygon.bounds))
    return logo, polygons, details, svg_attributes


def split_conformingly(vertices: np.ndarray, faces: np.ndarray):
    """Six-way face split adds interior support without cracks or T-junctions.

    Every shared base edge gets one shared midpoint. Every face gets a centroid.
    This avoids zero-thickness internal chords between boundary-only vertices.
    """
    edge_pairs = np.vstack((faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]))
    edge_pairs.sort(axis=1)
    edges, inverse = np.unique(edge_pairs, axis=0, return_inverse=True)
    edge_indices = (len(vertices) + inverse).reshape(3, len(faces)).T
    center_indices = len(vertices) + len(edges) + np.arange(len(faces))
    all_vertices = np.vstack((vertices, vertices[edges].mean(axis=1), vertices[faces].mean(axis=1)))
    a, b, c = faces.T
    ab, bc, ca = edge_indices.T
    m = center_indices
    all_faces = np.vstack((np.column_stack((a, ab, m)), np.column_stack((ab, b, m)), np.column_stack((b, bc, m)), np.column_stack((bc, c, m)), np.column_stack((c, ca, m)), np.column_stack((ca, a, m))))
    return all_vertices, all_faces


def prepare_component(polygon: Polygon, max_area: float):
    print(f"Preparing component area={polygon.area:.3f} boundary={len(polygon.exterior.coords)} holes={len(polygon.interiors)} max_area={max_area:.3f}", flush=True)
    vertices, faces = trimesh.creation.triangulate_polygon(polygon, engine="triangle", triangle_args=f"pq15a{max_area:.6f}")
    vertices, faces = split_conformingly(np.asarray(vertices), np.asarray(faces))
    distance = shapely.distance(shapely.points(vertices), polygon.boundary)
    boundary = distance < 1e-6
    distance[boundary] = 0
    edge_a = vertices[faces[:, 1]] - vertices[faces[:, 0]]
    edge_b = vertices[faces[:, 2]] - vertices[faces[:, 0]]
    area = np.abs(edge_a[:, 0] * edge_b[:, 1] - edge_a[:, 1] * edge_b[:, 0]) / 2
    if np.any(area < 1e-13):
        raise ValueError("Triangulation contains a zero-area face")
    if abs(area.sum() - polygon.area) > max(0.01, polygon.area * 1e-8):
        raise ValueError("Triangulation changed the source silhouette area")
    return {"vertices": vertices, "faces": faces, "distance": np.asarray(distance), "boundary": boundary, "polygon": polygon}


def smooth_inflation(prepared, bevel_px: float):
    """Solve a smooth rounded cap without distance-field medial-axis creases.

    The screened Poisson problem -b²Δu + u = 1, u=0 on all SVG
    contours, has a smooth interior and preserves every exterior/hole vertex.
    sqrt(u) keeps the vertical tangent needed where front and back meet. In a
    thin strip its profile is elliptical instead of the distance field's cusp.
    """
    vertices, faces = prepared["vertices"], prepared["faces"]
    triangles = vertices[faces]
    x, y = triangles[:, :, 0], triangles[:, :, 1]
    determinant = (x[:, 1] - x[:, 0]) * (y[:, 2] - y[:, 0]) - (y[:, 1] - y[:, 0]) * (x[:, 2] - x[:, 0])
    area = np.abs(determinant) / 2
    gradients = np.stack((np.column_stack((y[:, 1] - y[:, 2], y[:, 2] - y[:, 0], y[:, 0] - y[:, 1])),
                          np.column_stack((x[:, 2] - x[:, 1], x[:, 0] - x[:, 2], x[:, 1] - x[:, 0]))), axis=2)
    gradients /= determinant[:, None, None]
    stiffness = np.einsum("fik,fjk,f->fij", gradients, gradients, area)
    rows = np.repeat(faces, 3, axis=1).reshape(-1)
    columns = np.tile(faces, (1, 3)).reshape(-1)
    laplacian = coo_matrix((stiffness.reshape(-1), (rows, columns)), shape=(len(vertices), len(vertices))).tocsr()
    mass = np.bincount(faces.reshape(-1), weights=np.repeat(area / 3, 3), minlength=len(vertices))
    system = laplacian * bevel_px ** 2 + diags(mass)
    interior = np.flatnonzero(~prepared["boundary"])
    profile = np.zeros(len(vertices))
    profile[interior] = spsolve(system[interior][:, interior], mass[interior])
    if not np.isfinite(profile).all() or profile.min() < -1e-7:
        raise ValueError("Rounded profile solve produced an invalid height")
    profile = np.clip(profile, 0, 1)
    if np.any(profile[interior] <= 0):
        raise ValueError("Rounded profile collapsed an interior vertex")
    # Recover the smooth scalar gradient at mesh vertices. Applying the cap's
    # derivative after this recovery avoids averaging unrelated triangle slopes
    # beside the vertical-tangent boundary, which otherwise makes glossy ribs.
    face_gradient = np.einsum("fi,fik->fk", profile[faces], gradients)
    vertex_gradient = np.zeros((len(vertices), 2))
    for corner in range(3):
        np.add.at(vertex_gradient, faces[:, corner], face_gradient * area[:, None])
    vertex_gradient /= (mass * 3)[:, None]
    prepared["profile_gradient"] = vertex_gradient
    return profile


def build_surface(prepared, bounds, height, depth, bevel_px, normalization):
    x0, y0, x1, y1 = bounds
    scale = height / (y1 - y0)
    xy = prepared["vertices"].copy()
    xy[:, 0] = (xy[:, 0] - (x0 + x1) / 2) * scale
    xy[:, 1] = ((y0 + y1) / 2 - xy[:, 1]) * scale
    # A smooth elliptic cap avoids distance-field ridges in narrow strokes while
    # retaining a vertical tangent and the original XY contour at the seam.
    half_height = depth / 2 * np.sqrt(prepared["profile"]) / normalization
    half_height[prepared["boundary"]] = 0
    front = np.column_stack((xy, half_height))
    interior = np.flatnonzero(~prepared["boundary"])
    back = front[interior].copy()
    back[:, 2] *= -1
    vertices = np.vstack((front, back))
    back_indices = np.arange(len(front))
    back_indices[interior] = len(front) + np.arange(len(interior))
    front_faces = prepared["faces"].copy()
    edge_a = xy[front_faces[:, 1]] - xy[front_faces[:, 0]]
    edge_b = xy[front_faces[:, 2]] - xy[front_faces[:, 0]]
    orientation = edge_a[:, 0] * edge_b[:, 1] - edge_a[:, 1] * edge_b[:, 0]
    front_faces[orientation < 0] = front_faces[orientation < 0][:, ::-1]
    faces = np.vstack((front_faces, back_indices[front_faces[:, ::-1]]))
    mesh = trimesh.Trimesh(vertices=vertices, faces=faces, process=False)
    mesh.remove_unreferenced_vertices()
    if not mesh.is_watertight or not mesh.is_winding_consistent or mesh.volume <= 0:
        raise ValueError(f"Component is not a positive, closed volume: watertight={mesh.is_watertight}, winding={mesh.is_winding_consistent}, volume={mesh.volume}")
    if not np.isfinite(mesh.vertices).all() or not np.isfinite(mesh.vertex_normals).all():
        raise ValueError("Non-finite vertex or normal")
    if np.any(mesh.area_faces < 1e-16):
        raise ValueError("Mesh contains degenerate triangles")
    # At a rounded contour the front and reverse share the same outward XY
    # normal. Compute that exact limiting direction from the SVG seam edges.
    gradient_factor = depth / (4 * normalization * scale * np.sqrt(np.maximum(prepared["profile"], 1e-15)))
    front_normals = np.column_stack((-prepared["profile_gradient"][:, 0] * gradient_factor,
                                    prepared["profile_gradient"][:, 1] * gradient_factor,
                                    np.ones(len(front))))
    edges = np.vstack((front_faces[:, [0, 1]], front_faces[:, [1, 2]], front_faces[:, [2, 0]]))
    _, edge_inverse, edge_counts = np.unique(np.sort(edges, axis=1), axis=0, return_inverse=True, return_counts=True)
    seam_edges = edges[edge_counts[edge_inverse] == 1]
    seam_tangent = xy[seam_edges[:, 1]] - xy[seam_edges[:, 0]]
    seam_normal = np.column_stack((seam_tangent[:, 1], -seam_tangent[:, 0]))
    seam_normal /= np.linalg.norm(seam_normal, axis=1)[:, None]
    seam_vertex_normal = np.zeros((len(front), 2))
    np.add.at(seam_vertex_normal, seam_edges[:, 0], seam_normal)
    np.add.at(seam_vertex_normal, seam_edges[:, 1], seam_normal)
    front_normals[prepared["boundary"], :2] = seam_vertex_normal[prepared["boundary"]]
    front_normals[prepared["boundary"], 2] = 0
    front_normals /= np.linalg.norm(front_normals, axis=1)[:, None]
    back_normals = front_normals[interior].copy()
    back_normals[:, 2] *= -1
    mesh.vertex_normals = np.vstack((front_normals, back_normals))
    if not np.isfinite(mesh.vertex_normals).all():
        raise ValueError("Recovered contour-safe surface normals are not finite")
    mesh.visual = trimesh.visual.TextureVisuals(material=trimesh.visual.material.PBRMaterial(name="White ceramic", baseColorFactor=[242, 242, 242, 255], metallicFactor=0.02, roughnessFactor=0.29, doubleSided=False))
    return mesh


def debug_render(mesh: trimesh.Trimesh, destination: Path, yaw_degrees: float, pitch_degrees: float = -8, size: int = 1000):
    """Small deterministic software preview of the actual exported geometry."""
    from PIL import Image, ImageDraw
    yaw, pitch = np.deg2rad([yaw_degrees, pitch_degrees])
    ry = np.array([[np.cos(yaw), 0, np.sin(yaw)], [0, 1, 0], [-np.sin(yaw), 0, np.cos(yaw)]])
    rx = np.array([[1, 0, 0], [0, np.cos(pitch), -np.sin(pitch)], [0, np.sin(pitch), np.cos(pitch)]])
    rotation = rx @ ry
    vertices = mesh.vertices @ rotation.T
    normals = mesh.vertex_normals @ rotation.T
    scale = size * 0.84 / 3
    points = np.column_stack((size / 2 + vertices[:, 0] * scale, size / 2 - vertices[:, 1] * scale))
    light = np.array([-0.45, 0.65, 0.9]); light /= np.linalg.norm(light)
    image = Image.new("RGB", (size, size), (10, 10, 10))
    draw = ImageDraw.Draw(image)
    order = np.argsort(vertices[mesh.faces, 2].mean(axis=1), kind="stable")
    face_normals = normals[mesh.faces].mean(axis=1)
    face_normals /= np.linalg.norm(face_normals, axis=1)[:, None]
    luminance = np.clip(0.26 + 0.72 * np.maximum(0, face_normals @ light) + 0.06 * np.maximum(0, face_normals[:, 2]) ** 20, 0, 1)
    for index in order:
        if face_normals[index, 2] < 0:
            continue
        gray = int(round(242 * luminance[index]))
        polygon = points[mesh.faces[index]]
        draw.polygon([tuple(point) for point in polygon], fill=(gray, gray, gray))
    image.save(destination)


def main():
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser()
    parser.add_argument("--svg", type=Path, default=root / "src/assets/paradigma.svg")
    parser.add_argument("--output", type=Path, default=root / "src/assets/models")
    parser.add_argument("--height", type=float, default=3.0)
    parser.add_argument("--depth", type=float, default=0.30)
    parser.add_argument("--tolerance", type=float, default=0.30)
    parser.add_argument("--bevel-px", type=float, default=42)
    parser.add_argument("--max-area", type=float, default=350)
    parser.add_argument("--face-budget", type=int, default=100000)
    parser.add_argument("--debug-renders", action="store_true")
    args = parser.parse_args()
    if min(args.height, args.depth, args.tolerance, args.bevel_px, args.max_area) <= 0:
        parser.error("All modeling dimensions must be positive")
    logo, polygons, details, svg_attributes = load_logo(args.svg, args.tolerance)
    max_area = args.max_area
    for _attempt in range(6):
        prepared = [prepare_component(polygon, max_area) for polygon in polygons]
        face_count = sum(len(part["faces"]) * 2 for part in prepared)
        print(f"Mesh budget attempt={_attempt + 1} faces={face_count}", flush=True)
        if face_count <= args.face_budget:
            break
        max_area *= 1.6
    if face_count > args.face_budget:
        raise ValueError(f"The contour-safe mesh needs {face_count} faces, beyond {args.face_budget}")
    for part in prepared:
        part["profile"] = smooth_inflation(part, args.bevel_px)
    normalization = max(np.sqrt(part["profile"]).max() for part in prepared)
    meshes = [build_surface(part, logo.bounds, args.height, args.depth, args.bevel_px, normalization) for part in prepared]
    combined = trimesh.util.concatenate(meshes)
    scene = trimesh.Scene()
    component_details = []
    for index, (mesh, part) in enumerate(zip(meshes, prepared), 1):
        name = f"paradigma_relief_{index:02d}"
        scene.add_geometry(mesh, node_name=name, geom_name=name)
        component_details.append({"name": name, "vertices": len(mesh.vertices), "faces": len(mesh.faces), "watertight": bool(mesh.is_watertight), "winding_consistent": bool(mesh.is_winding_consistent), "volume": float(mesh.volume), "bounds": mesh.bounds.tolist(), "source_bounds_svg_px": list(part["polygon"].bounds)})
    args.output.mkdir(parents=True, exist_ok=True)
    glb_path = args.output / "paradigma-relief.glb"
    obj_path = args.output / "paradigma-relief.obj"
    glb_data = trimesh.exchange.gltf.export_glb(scene, include_normals=True)
    # Five decimal places stay far below the SVG flattening tolerance while
    # keeping the editable OBJ, as well as the GLB, below the 3 MB asset budget.
    obj_data = trimesh.exchange.obj.export_obj(combined, include_normals=True, include_color=False, include_texture=False, digits=5).encode("utf-8")
    if max(len(glb_data), len(obj_data)) > 3_000_000:
        raise ValueError("A serialized relief asset exceeds the 3 MB size budget")
    metadata = {
        "name": "Paradigma · Relevo Escultural",
        "kind": "svg-contour-relief",
        "generator": "tools/build-paradigma-relief.py",
        "source": "paradigma.svg",
        "source_sha256": hashlib.sha256(args.svg.read_bytes()).hexdigest(),
        "source_view_box": svg_attributes.get("viewBox"),
        "source_paths": details,
        "coordinate_system": {"up": "+Y", "front": "+Z", "svg_left_is": "-X", "origin": "bounding-box center", "units": "model units"},
        "dimensions": combined.extents.tolist(),
        "bounds": combined.bounds.tolist(),
        "vertices": len(combined.vertices),
        "faces": len(combined.faces),
        "components": component_details,
        "watertight": bool(combined.is_watertight),
        "winding_consistent": bool(combined.is_winding_consistent),
        "finite_normals": bool(np.isfinite(combined.vertex_normals).all()),
        "volume": float(combined.volume),
        "source_area_svg_px2": float(logo.area),
        "parameters": {"height": args.height, "depth": args.depth, "curve_flatten_tolerance_svg_px": args.tolerance, "contour_simplify_tolerance_svg_px": args.tolerance / 3, "bevel_distance_svg_px": args.bevel_px, "triangulation_max_area_svg_px2": max_area, "surface_profile": "sqrt-screened-poisson", "profile_boundary": "zero on original SVG exterior and hole contours", "surface_normals": "recovered finite-element gradient with exact outward SVG seam normals"},
        "files": {"glb": glb_path.name, "obj": obj_path.name, "glb_bytes": len(glb_data), "obj_bytes": len(obj_data)},
        "notes": ["Actual closed triangle meshes with smooth vertex normals and a white ceramic PBR material.", "The original compound even-odd hole and all nine source paths contribute to the geometry.", "Front identity and negative spaces follow the SVG contours within the recorded flattening tolerance.", "Sub-tolerance holes smaller than .09 SVG px² are removed to repair an almost-collinear traced-outline micro-void.", "Thickness and rounded reverse surfaces are designed relief geometry, not recovered anatomical depth.", "Disconnected white details remain separate closed volumes inside one scene.", "A screened Poisson cap removes nearest-boundary distance cusps in narrow strokes without moving the SVG contours."],
    }
    # Serialize and validate all outputs before publishing any of them. Replacing
    # each same-directory temporary file is atomic for a running static server.
    outputs = [(glb_path, glb_data), (obj_path, obj_data), (args.output / "paradigma-relief.json", (json.dumps(metadata, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))]
    temporary = []
    try:
        for path, data in outputs:
            with tempfile.NamedTemporaryFile(dir=args.output, prefix=f".{path.name}.", delete=False) as handle:
                os.fchmod(handle.fileno(), 0o644)
                handle.write(data)
                temporary.append((Path(handle.name), path))
        for temporary_path, path in temporary:
            os.replace(temporary_path, path)
    finally:
        for temporary_path, _path in temporary:
            temporary_path.unlink(missing_ok=True)
    if args.debug_renders:
        debug_dir = root / "output/modeling-relief"
        debug_dir.mkdir(parents=True, exist_ok=True)
        for yaw, label in [(0, "front"), (35, "three-quarter"), (75, "side")]:
            debug_render(combined, debug_dir / f"paradigma-relief-{label}.png", yaw)
    print(json.dumps({"glb": str(glb_path), "obj": str(obj_path), "vertices": len(combined.vertices), "faces": len(combined.faces), "components": len(meshes), "glb_bytes": glb_path.stat().st_size, "bounds": combined.bounds.tolist(), "watertight": bool(combined.is_watertight)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
