"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import type { TableShape } from "@/components/TopDownEditor";

const SCALE = 1 / 10; // 0-100 plan units -> ~0-10 meters
const CHAIR_COLOR = "#52525b";
const CHAIR_OFFSET = 0.28; // gap between table edge and chair, in scaled world units

interface Props {
  perimeter: [number, number][];
  tables: TableShape[];
  selectedIds: string[];
  wallColor?: string;
  floorColor?: string;
  tableColor?: string;
}

function createChairMesh(color: string): THREE.Group {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color });
  const seatSize = 0.32;
  const seatY = 0.4;

  const seat = new THREE.Mesh(new THREE.BoxGeometry(seatSize, 0.05, seatSize), mat);
  seat.position.y = seatY;
  group.add(seat);

  // Backrest sits at local +z; combined with Object3D.lookAt() (which faces -z at
  // the target) this makes the chair automatically face whatever it looks at.
  const back = new THREE.Mesh(new THREE.BoxGeometry(seatSize, 0.36, 0.05), mat);
  back.position.set(0, seatY + 0.18, seatSize / 2 - 0.025);
  group.add(back);

  const legGeo = new THREE.BoxGeometry(0.04, seatY, 0.04);
  const legOffset = seatSize / 2 - 0.03;
  for (const [lx, lz] of [
    [legOffset, legOffset],
    [-legOffset, legOffset],
    [legOffset, -legOffset],
    [-legOffset, -legOffset],
  ]) {
    const leg = new THREE.Mesh(legGeo, mat);
    leg.position.set(lx, seatY / 2, lz);
    group.add(leg);
  }

  return group;
}

function rectChairPositions(width: number, depth: number, seats: number, offset: number) {
  const w = width + offset * 2;
  const d = depth + offset * 2;
  const perim = 2 * (w + d);
  const points: { x: number; z: number }[] = [];
  for (let i = 0; i < seats; i++) {
    let dist = (perim * i) / seats;
    if (dist <= w) {
      points.push({ x: -w / 2 + dist, z: -d / 2 });
    } else if (dist <= w + d) {
      dist -= w;
      points.push({ x: w / 2, z: -d / 2 + dist });
    } else if (dist <= 2 * w + d) {
      dist -= w + d;
      points.push({ x: w / 2 - dist, z: d / 2 });
    } else {
      dist -= 2 * w + d;
      points.push({ x: -w / 2, z: d / 2 - dist });
    }
  }
  return points;
}

function circleChairPositions(radius: number, seats: number, offset: number) {
  const r = radius + offset;
  const points: { x: number; z: number }[] = [];
  for (let i = 0; i < seats; i++) {
    const angle = (i / seats) * Math.PI * 2;
    points.push({ x: r * Math.sin(angle), z: r * Math.cos(angle) });
  }
  return points;
}

export default function Scene3D({
  perimeter,
  tables,
  selectedIds,
  wallColor = "#a1a1aa",
  floorColor = "#e4e4e7",
  tableColor = "#6366f1",
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    labelRenderer: CSS2DRenderer;
    controls: OrbitControls;
    tableGroup: THREE.Group;
    floorGroup: THREE.Group;
  } | null>(null);

  // Setup scene once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#f4f4f5");

    const camera = new THREE.PerspectiveCamera(
      50,
      container.clientWidth / container.clientHeight,
      0.1,
      100
    );
    camera.position.set(6, 7, 9);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.style.position = "relative";
    container.style.overflow = "hidden";
    container.appendChild(renderer.domElement);

    const labelRenderer = new CSS2DRenderer();
    labelRenderer.setSize(container.clientWidth, container.clientHeight);
    labelRenderer.domElement.style.position = "absolute";
    labelRenderer.domElement.style.top = "0px";
    labelRenderer.domElement.style.left = "0px";
    labelRenderer.domElement.style.pointerEvents = "none";
    container.appendChild(labelRenderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(5, 0, 5);
    controls.enableDamping = true;
    controls.update();

    const hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1.2);
    scene.add(hemi);
    const dir = new THREE.DirectionalLight(0xffffff, 1);
    dir.position.set(8, 12, 6);
    scene.add(dir);

    const floorGroup = new THREE.Group();
    scene.add(floorGroup);
    const tableGroup = new THREE.Group();
    scene.add(tableGroup);

    let frameId: number;
    const animate = () => {
      controls.update();
      renderer.render(scene, camera);
      labelRenderer.render(scene, camera);
      frameId = requestAnimationFrame(animate);
    };
    animate();

    const handleResize = () => {
      if (!container) return;
      camera.aspect = container.clientWidth / container.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
      labelRenderer.setSize(container.clientWidth, container.clientHeight);
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    stateRef.current = {
      scene,
      camera,
      renderer,
      labelRenderer,
      controls,
      tableGroup,
      floorGroup,
    };

    return () => {
      cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      controls.dispose();
      renderer.dispose();
      container.removeChild(renderer.domElement);
      container.removeChild(labelRenderer.domElement);
      stateRef.current = null;
    };
  }, []);

  // Update floor/walls when perimeter or colors change
  useEffect(() => {
    const s = stateRef.current;
    if (!s) return;
    s.floorGroup.clear();

    if (perimeter.length < 3) return;

    const shape = new THREE.Shape(
      perimeter.map(([x, y]) => new THREE.Vector2(x * SCALE, y * SCALE))
    );

    const floorGeo = new THREE.ShapeGeometry(shape);
    const floorMat = new THREE.MeshStandardMaterial({ color: floorColor, side: THREE.DoubleSide });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = Math.PI / 2;
    s.floorGroup.add(floor);

    const wallHeight = 1.2;
    const points = perimeter.map(([x, y]) => new THREE.Vector3(x * SCALE, 0, y * SCALE));
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      const length = a.distanceTo(b);
      const wallGeo = new THREE.BoxGeometry(length, wallHeight, 0.08);
      const wallMat = new THREE.MeshStandardMaterial({ color: wallColor });
      const wall = new THREE.Mesh(wallGeo, wallMat);
      const mid = a.clone().add(b).multiplyScalar(0.5);
      wall.position.set(mid.x, wallHeight / 2, mid.z);
      wall.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
      s.floorGroup.add(wall);
    }
  }, [perimeter, wallColor, floorColor]);

  // Update tables (+ chairs) when they or the palette change
  useEffect(() => {
    const s = stateRef.current;
    if (!s) return;
    s.tableGroup.clear();

    for (const t of tables) {
      const isSelected = selectedIds.includes(t.id);
      const color = isSelected ? "#18181b" : tableColor;
      const mat = new THREE.MeshStandardMaterial({ color });
      const tableHeight = 0.75;

      let mesh: THREE.Mesh;
      const seats = Math.min(Math.max(Math.round(t.seats || 2), 1), 10);

      if (t.shape === "circle") {
        const radius = (Math.min(t.width, t.height) * SCALE) / 2;
        mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, tableHeight, 24), mat);
        for (const p of circleChairPositions(radius, seats, CHAIR_OFFSET)) {
          const chair = createChairMesh(CHAIR_COLOR);
          chair.position.set(p.x, 0, p.z);
          chair.lookAt(0, 0, 0);
          mesh.add(chair);
        }
      } else {
        const fullW = t.width * SCALE;
        const fullD = t.height * SCALE;
        mesh = new THREE.Mesh(new THREE.BoxGeometry(fullW, tableHeight, fullD), mat);
        for (const p of rectChairPositions(fullW, fullD, seats, CHAIR_OFFSET)) {
          const chair = createChairMesh(CHAIR_COLOR);
          chair.position.set(p.x, 0, p.z);
          chair.lookAt(0, 0, 0);
          mesh.add(chair);
        }
      }
      mesh.position.set(t.pos_x * SCALE, tableHeight / 2, t.pos_y * SCALE);
      mesh.rotation.y = -(t.rotation * Math.PI) / 180;
      s.tableGroup.add(mesh);

      const labelDiv = document.createElement("div");
      labelDiv.textContent = t.label;
      labelDiv.style.fontSize = "11px";
      labelDiv.style.fontWeight = "600";
      labelDiv.style.color = isSelected ? "#ffffff" : "#27272a";
      labelDiv.style.background = isSelected ? "#18181b" : "rgba(255,255,255,0.9)";
      labelDiv.style.padding = "1px 6px";
      labelDiv.style.borderRadius = "4px";
      labelDiv.style.whiteSpace = "nowrap";
      const label = new CSS2DObject(labelDiv);
      label.position.set(0, tableHeight / 2 + 0.35, 0);
      mesh.add(label);
    }
  }, [tables, selectedIds, tableColor]);

  return <div ref={containerRef} className="h-full w-full rounded-lg" />;
}
