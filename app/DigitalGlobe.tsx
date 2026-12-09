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
    let settleFrame = 0;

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
      const camera = globe.camera() as THREE.PerspectiveCamera;
      const target = controls.target as THREE.Vector3;

      controls.enabled = true;
      controls.enableRotate = true;
      controls.enablePan = false;
      controls.enableZoom = false;
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.rotateSpeed = 0.85;
      controls.autoRotate = true;
      controls.autoRotateSpeed = 2;
      controls.minPolarAngle = 0;
      controls.maxPolarAngle = Math.PI;

      // Preserve the finger's angular momentum after release. Let OrbitControls'
      // native damping carry the globe in the same direction before gently
      // bringing only the polar angle back to the equator.
      const stopSettling = () => {
        if (settleFrame) cancelAnimationFrame(settleFrame);
        settleFrame = 0;
      };

      const onInteractionStart = () => {
        stopSettling();
        controls.autoRotate = false;
        controls.enableDamping = true;
      };

      const onInteractionEnd = () => {
        stopSettling();
        controls.autoRotate = false;
        // Do not freeze the controls here: their damping is the release momentum.
        controls.enableDamping = true;
        const releasedAt = performance.now();
        const momentumWindow = 900;

        const coastThenSettle = (now: number) => {
          if (disposed) return;
          if (now - releasedAt < momentumWindow) {
            settleFrame = requestAnimationFrame(coastThenSettle);
            return;
          }

          // Momentum has naturally decayed. Now ease the viewing axis to the
          // equator without changing the longitude or distance.
          controls.enableDamping = false;
          const offset = new THREE.Vector3().subVectors(camera.position, target);
          const spherical = new THREE.Spherical().setFromVector3(offset);
          const startPhi = spherical.phi;
          const targetPhi = Math.PI / 2;
          const startedAt = now;
          const duration = 1900;

          const settle = (frameNow: number) => {
            if (disposed) return;
            const t = Math.min(1, (frameNow - startedAt) / duration);
            const eased = t * t * (3 - 2 * t);
            spherical.phi = THREE.MathUtils.lerp(startPhi, targetPhi, eased);
            offset.setFromSpherical(spherical);
            camera.position.copy(target).add(offset);
            camera.lookAt(target);
            controls.update();

            if (t < 1) {
              settleFrame = requestAnimationFrame(settle);
            } else {
              settleFrame = 0;
              controls.enableDamping = true;
              controls.autoRotate = true;
              controls.update();
            }
          };

          settleFrame = requestAnimationFrame(settle);
        };

        settleFrame = requestAnimationFrame(coastThenSettle);
      };
      controls.addEventListener("start", onInteractionStart);
      controls.addEventListener("end", onInteractionEnd);

      resizeObserver = new ResizeObserver(() => {
        if (host.current && globe) {
          globe.width(host.current.clientWidth).height(host.current.clientHeight);
        }
      });
      resizeObserver.observe(host.current);

      (globe as any).__axisCleanup = () => {
        stopSettling();
        controls.removeEventListener("start", onInteractionStart);
        controls.removeEventListener("end", onInteractionEnd);
      };
    };

    start().catch(() => {
      if (host.current) host.current.dataset.failed = "true";
    });

    return () => {
      disposed = true;
      resizeObserver?.disconnect();
      globe?.__axisCleanup?.();
      globe?._destructor?.();
      if (host.current) host.current.innerHTML = "";
    };
  }, []);

  return <div ref={host} className="digital-globe" role="img" aria-label="كرة أرضية ثلاثية الأبعاد؛ اسحبها باللمس لتدويرها وتعود لمحورها بسلاسة عند تركها" />;
}
