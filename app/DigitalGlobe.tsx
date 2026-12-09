"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { feature } from "topojson-client";
import world from "world-atlas/countries-50m.json";

type GlobeConstructor = new (element: HTMLElement, options?: Record<string, unknown>) => any;

export default function DigitalGlobe() {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let disposed = false;
    let globe: any;
    let resizeObserver: ResizeObserver | undefined;
    let animationFrame = 0;
    let globeRoot: THREE.Object3D | null = null;
    let previousTime = 0;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    const findGlobeRoot = (scene: THREE.Scene): THREE.Object3D | null => {
      // Globe.GL adds its ThreeGlobe instance as one scene child. Find the
      // child that owns the actual sphere, without moving/reparenting anything.
      for (const child of scene.children) {
        let hasSphere = false;
        child.traverse((object) => {
          const mesh = object as THREE.Mesh;
          const geometry = mesh.geometry as THREE.BufferGeometry | undefined;
          if (mesh.isMesh && geometry?.type === "SphereGeometry") hasSphere = true;
        });
        if (hasSphere) return child;
      }
      return null;
    };

    const start = async () => {
      const [{ default: GlobeCtor }] = await Promise.all([import("globe.gl")]);
      if (disposed || !host.current) return;

      const topo = world as unknown as { objects: { countries: unknown } };
      const countries = feature(topo as never, topo.objects.countries as never) as unknown as {
        features: Array<{ geometry: unknown; properties?: Record<string, unknown> }>
      };

      globe = new (GlobeCtor as unknown as GlobeConstructor)(host.current, {
        rendererConfig: { antialias: true, alpha: true, powerPreference: "high-performance" },
        animateIn: false,
        waitForGlobeReady: true
      });

      globe
        .width(host.current.clientWidth)
        .height(host.current.clientHeight)
        .backgroundColor("rgba(0,0,0,0)")
        .showGlobe(true)
        .showAtmosphere(true)
        .atmosphereColor("#36ef91")
        .atmosphereAltitude(0.13)
        .globeMaterial(new THREE.MeshPhongMaterial({
          color: "#063a25",
          emissive: "#021b10",
          emissiveIntensity: 0.55,
          shininess: 22,
          specular: new THREE.Color("#58b77c")
        }))
        .polygonsData(countries.features)
        .polygonGeoJsonGeometry((d: any) => d.geometry)
        .polygonCapColor(() => "#25b969")
        .polygonSideColor(() => "#0b663d")
        .polygonStrokeColor(() => "rgba(164,255,197,0.38)")
        .polygonAltitude(0.004)
        .polygonCapCurvatureResolution(3)
        .polygonsTransitionDuration(0)
        .pointOfView({ lat: 18, lng: 12, altitude: 2.18 });

      // Disable camera orbit. We rotate only the existing globe object in place.
      const controls = globe.controls();
      controls.enabled = false;
      controls.autoRotate = false;
      controls.enableZoom = false;
      controls.enablePan = false;

      const scene = globe.scene() as THREE.Scene;
      globeRoot = findGlobeRoot(scene);

      const element = host.current;
      const onPointerDown = (event: PointerEvent) => {
        if (event.pointerType === "mouse" && event.button !== 0) return;
        dragging = true;
        lastX = event.clientX;
        lastY = event.clientY;
        element.setPointerCapture?.(event.pointerId);
        event.preventDefault();
      };
      const onPointerMove = (event: PointerEvent) => {
        if (!dragging || !globeRoot) return;
        const dx = event.clientX - lastX;
        const dy = event.clientY - lastY;
        lastX = event.clientX;
        lastY = event.clientY;

        const camera = globe.camera() as THREE.Camera;
        const cameraRight = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion).normalize();
        const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), dx * 0.008);
        const pitch = new THREE.Quaternion().setFromAxisAngle(cameraRight, dy * 0.008);
        globeRoot.quaternion.premultiply(yaw).premultiply(pitch).normalize();
        event.preventDefault();
      };
      const onPointerUp = (event: PointerEvent) => {
        dragging = false;
        if (element.hasPointerCapture?.(event.pointerId)) {
          element.releasePointerCapture(event.pointerId);
        }
      };

      element.addEventListener("pointerdown", onPointerDown, { passive: false });
      element.addEventListener("pointermove", onPointerMove, { passive: false });
      element.addEventListener("pointerup", onPointerUp);
      element.addEventListener("pointercancel", onPointerUp);
      element.addEventListener("lostpointercapture", onPointerUp);

      const animate = (time: number) => {
        if (disposed) return;
        const delta = previousTime ? Math.min((time - previousTime) / 1000, 0.05) : 0;
        previousTime = time;
        if (globeRoot && !dragging) {
          // Same default rate as OrbitControls autoRotateSpeed = 2.
          globeRoot.rotateY(-(2 * Math.PI / 60) * 2 * delta);
        }
        animationFrame = requestAnimationFrame(animate);
      };
      animationFrame = requestAnimationFrame(animate);

      resizeObserver = new ResizeObserver(() => {
        if (host.current && globe) {
          globe.width(host.current.clientWidth).height(host.current.clientHeight);
        }
      });
      resizeObserver.observe(element);

      return () => {
        element.removeEventListener("pointerdown", onPointerDown);
        element.removeEventListener("pointermove", onPointerMove);
        element.removeEventListener("pointerup", onPointerUp);
        element.removeEventListener("pointercancel", onPointerUp);
        element.removeEventListener("lostpointercapture", onPointerUp);
      };
    };

    let removePointerListeners: (() => void) | undefined;
    start().then((cleanup) => { removePointerListeners = cleanup; }).catch(() => {
      if (host.current) host.current.dataset.failed = "true";
    });

    return () => {
      disposed = true;
      cancelAnimationFrame(animationFrame);
      removePointerListeners?.();
      resizeObserver?.disconnect();
      globe?._destructor?.();
      if (host.current) host.current.innerHTML = "";
    };
  }, []);

  return <div ref={host} className="digital-globe" role="img" aria-label="كرة أرضية ثلاثية الأبعاد؛ اسحبها باللمس لتدويرها" />;
}
