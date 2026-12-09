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

      const controls = globe.controls();
      controls.enabled = false;
      const camera = globe.camera() as THREE.PerspectiveCamera;
      const scene = globe.scene() as THREE.Scene;
      const pivot = new THREE.Group();
      scene.add(pivot);

      // Put every rendered globe layer under one pivot while leaving cameras and lights untouched.
      const visualObjects = scene.children.filter((object) =>
        object !== pivot &&
        !(object instanceof THREE.Camera) &&
        !(object instanceof THREE.Light)
      );
      for (const object of visualObjects) pivot.attach(object);

      const defaultSpeed = 2;
      const pointer = { active: false, x: 0, y: 0 };
      let animationFrame = 0;
      let previousFrame = 0;
      let settleStarted = 0;
      let settleFrom = new THREE.Quaternion();
      let settleTo = new THREE.Quaternion();
      const dragRotation = new THREE.Quaternion();
      const yawRotation = new THREE.Quaternion();
      const pitchRotation = new THREE.Quaternion();
      const right = new THREE.Vector3();
      const up = new THREE.Vector3();
      const worldUp = new THREE.Vector3(0, 1, 0);

      const beginDrag = (event: PointerEvent) => {
        pointer.active = true;
        pointer.x = event.clientX;
        pointer.y = event.clientY;
        settleStarted = 0;
        event.preventDefault();
      };
      const moveDrag = (event: PointerEvent) => {
        if (!pointer.active) return;
        const dx = event.clientX - pointer.x;
        const dy = event.clientY - pointer.y;
        pointer.x = event.clientX;
        pointer.y = event.clientY;

        // Rotate the globe itself, not the camera: there are no polar limits or axis flips.
        right.set(1, 0, 0).applyQuaternion(camera.quaternion).normalize();
        up.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();
        yawRotation.setFromAxisAngle(up, -dx * 0.008);
        pitchRotation.setFromAxisAngle(right, -dy * 0.008);
        dragRotation.copy(yawRotation).multiply(pitchRotation);
        pivot.quaternion.premultiply(dragRotation).normalize();
      };
      const endDrag = () => {
        if (!pointer.active) return;
        pointer.active = false;

        // Ease only the globe's tilt back to level, preserving its current heading.
        const euler = new THREE.Euler().setFromQuaternion(pivot.quaternion, "YXZ");
        settleTo.setFromEuler(new THREE.Euler(0, euler.y, 0, "YXZ"));
        settleFrom.copy(pivot.quaternion);
        settleStarted = performance.now();
      };
      const animate = (now: number) => {
        if (disposed || !globe) return;
        const delta = previousFrame ? Math.min((now - previousFrame) / 1000, 0.05) : 0;
        previousFrame = now;

        if (!pointer.active) {
          if (settleStarted) {
            const t = Math.min((now - settleStarted) / 1900, 1);
            const eased = t * t * (3 - 2 * t);
            pivot.quaternion.copy(settleFrom).slerp(settleTo, eased).normalize();
            if (t >= 1) settleStarted = 0;
          } else {
            pivot.rotateY(-(2 * Math.PI / 60) * defaultSpeed * delta);
          }
        }
        animationFrame = requestAnimationFrame(animate);
      };

      const element = host.current;
      element.addEventListener("pointerdown", beginDrag);
      window.addEventListener("pointermove", moveDrag, { passive: true });
      window.addEventListener("pointerup", endDrag, { passive: true });
      window.addEventListener("pointercancel", endDrag, { passive: true });
      animationFrame = requestAnimationFrame(animate);

      resizeObserver = new ResizeObserver(() => {
        if (host.current && globe) {
          globe.width(host.current.clientWidth).height(host.current.clientHeight);
        }
      });
      resizeObserver.observe(element);

      return () => {
        element.removeEventListener("pointerdown", beginDrag);
        window.removeEventListener("pointermove", moveDrag);
        window.removeEventListener("pointerup", endDrag);
        window.removeEventListener("pointercancel", endDrag);
        if (animationFrame) cancelAnimationFrame(animationFrame);
      };

    };

    let removePointerListeners: (() => void) | undefined;
    start().then((cleanup) => { removePointerListeners = cleanup; }).catch(() => {
      if (host.current) host.current.dataset.failed = "true";
    });

    return () => {
      disposed = true;
      removePointerListeners?.();
      resizeObserver?.disconnect();
      globe?._destructor?.();
      if (host.current) host.current.innerHTML = "";
    };
  }, []);

  return <div ref={host} className="digital-globe" role="img" aria-label="كرة أرضية ثلاثية الأبعاد؛ اسحبها باللمس لتدويرها، ثم تعود لمحورها وتستأنف الدوران تلقائيًا" />;
}
