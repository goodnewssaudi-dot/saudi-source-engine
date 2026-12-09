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
      const target = new THREE.Vector3(0, 0, 0);
      const homePhi = THREE.MathUtils.degToRad(72);
      const defaultSpeed = 2;
      const spherical = new THREE.Spherical();
      const offset = new THREE.Vector3();
      const nextOffset = new THREE.Vector3();
      const pointer = { active: false, x: 0, y: 0 };
      let autoSpeed = defaultSpeed;
      let settleStarted = 0;
      let settleFromPhi = homePhi;
      let speedStarted = 0;
      let animationFrame = 0;
      let previousFrame = 0;

      const readSpherical = () => {
        offset.copy(camera.position).sub(target);
        spherical.setFromVector3(offset);
      };
      const applySpherical = () => {
        // Reflect across each pole instead of clamping: vertical rotation can continue forever.
        while (spherical.phi < 0) {
          spherical.phi = -spherical.phi;
          spherical.theta += Math.PI;
        }
        while (spherical.phi > Math.PI) {
          spherical.phi = 2 * Math.PI - spherical.phi;
          spherical.theta += Math.PI;
        }
        nextOffset.setFromSpherical(spherical);
        camera.position.copy(target).add(nextOffset);
        camera.lookAt(target);
      };
      const animate = (now: number) => {
        if (disposed || !globe) return;
        const delta = previousFrame ? Math.min((now - previousFrame) / 1000, 0.05) : 0;
        previousFrame = now;
        if (!pointer.active) {
          readSpherical();
          if (settleStarted) {
            const t = Math.min((now - settleStarted) / 1450, 1);
            const eased = t * t * (3 - 2 * t);
            spherical.phi = settleFromPhi + (homePhi - settleFromPhi) * eased;
            const speedT = Math.min((now - speedStarted) / 1900, 1);
            const speedEase = speedT * speedT * (3 - 2 * speedT);
            autoSpeed = defaultSpeed * speedEase;
            if (t >= 1 && speedT >= 1) settleStarted = 0;
          } else {
            spherical.theta -= (2 * Math.PI / 60) * autoSpeed * delta;
          }
          applySpherical();
        }
        animationFrame = requestAnimationFrame(animate);
      };
      const beginDrag = (event: PointerEvent) => {
        pointer.active = true;
        pointer.x = event.clientX;
        pointer.y = event.clientY;
        settleStarted = 0;
        autoSpeed = 0;
        event.preventDefault();
      };
      const moveDrag = (event: PointerEvent) => {
        if (!pointer.active) return;
        const dx = event.clientX - pointer.x;
        const dy = event.clientY - pointer.y;
        pointer.x = event.clientX;
        pointer.y = event.clientY;
        readSpherical();
        spherical.theta -= dx * 0.006;
        spherical.phi += dy * 0.006;
        applySpherical();
      };
      const endDrag = () => {
        if (!pointer.active) return;
        pointer.active = false;
        readSpherical();
        settleFromPhi = spherical.phi;
        settleStarted = performance.now();
        speedStarted = settleStarted;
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

      return () => {
        element.removeEventListener("pointerdown", onPointerDown);
        window.removeEventListener("pointerup", onPointerUp);
        window.removeEventListener("pointercancel", onPointerUp);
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
