"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import type { TableShape } from "@/components/TopDownEditor";

const SCALE = 1 / 10; // 0-100 plan units -> ~0-10 meters

interface Props {
  perimeter: [number, number][];
  tables: TableShape[];
  selectedIds: string[];
}

export default function Scene3D({ perimeter, tables, selectedIds }: Props) {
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

  // Update floor/walls when perimeter changes
  useEffect(() => {
    const s = stateRef.current;
    if (!s) return;
    s.floorGroup.clear();

    if (perimeter.length < 3) return;

    const shape = new THREE.Shape(
      perimeter.map(([x, y]) => new THREE.Vector2(x * SCALE, y * SCALE))
    );

    const floorGeo = new THREE.ShapeGeometry(shape);
    const floorMat = new THREE.MeshStandardMaterial({ color: "#e4e4e7", side: THREE.DoubleSide });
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
      const wallMat = new THREE.MeshStandardMaterial({ color: "#a1a1aa" });
      const wall = new THREE.Mesh(wallGeo, wallMat);
      const mid = a.clone().add(b).multiplyScalar(0.5);
      wall.position.set(mid.x, wallHeight / 2, mid.z);
      wall.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
      s.floorGroup.add(wall);
    }
  }, [perimeter]);

  // Update tables when they change
  useEffect(() => {
    const s = stateRef.current;
    if (!s) return;
    s.tableGroup.clear();

    for (const t of tables) {
      const isSelected = selectedIds.includes(t.id);
      const color = isSelected ? "#18181b" : "#6366f1";
      const mat = new THREE.MeshStandardMaterial({ color });
      const tableHeight = 0.75;

      let mesh: THREE.Mesh;
      if (t.shape === "circle") {
        const radius = (Math.min(t.width, t.height) * SCALE) / 2;
        mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, tableHeight, 24), mat);
      } else {
        mesh = new THREE.Mesh(
          new THREE.BoxGeometry(t.width * SCALE, tableHeight, t.height * SCALE),
          mat
        );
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
  }, [tables, selectedIds]);

  return <div ref={containerRef} className="h-full w-full rounded-lg" />;
}
