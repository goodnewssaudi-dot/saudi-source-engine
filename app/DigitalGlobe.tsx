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
      const homePhi = THREE.MathUtils.degToRad(72);
      const defaultSpeed = 2;

      controls.autoRotate = true;
      controls.autoRotateSpeed = defaultSpeed;
      controls.enableZoom = false;
      controls.enablePan = false;
      controls.enableRotate = true;
      controls.enableDamping = true;
      controls.dampingFactor = 0.075;
      controls.rotateSpeed = 0.7;

      const stopSettling = () => {
        if (settleFrame) cancelAnimationFrame(settleFrame);
        settleFrame = 0;
      };

      const onPointerDown = () => {
        stopSettling();
        controls.autoRotate = false;
        controls.autoRotateSpeed = 0;
      };

      const onPointerUp = () => {
        stopSettling();
        const startedAt = performance.now();
        const settleDuration = 850;
        const speedRampDuration = 1100;
        const startSpeed = 0;
        const spherical = new THREE.Spherical();
        const offset = new THREE.Vector3();
        const nextOffset = new THREE.Vector3();

        const animateReturn = (now: number) => {
          if (disposed || !globe) return;
          const elapsed = now - startedAt;
          const settleProgress = Math.min(elapsed / settleDuration, 1);
          const eased = 1 - Math.pow(1 - settleProgress, 3);

          offset.copy(camera.position).sub(target);
          spherical.setFromVector3(offset);
          spherical.phi += (homePhi - spherical.phi) * eased;
          spherical.makeSafe();
          nextOffset.setFromSpherical(spherical);
          camera.position.copy(target).add(nextOffset);
          camera.lookAt(target);
          controls.update();

          const speedProgress = Math.min(elapsed / speedRampDuration, 1);
          controls.autoRotateSpeed = startSpeed + defaultSpeed * (1 - Math.pow(1 - speedProgress, 3));
          controls.autoRotate = true;

          if (settleProgress < 1 || speedProgress < 1) {
            settleFrame = requestAnimationFrame(animateReturn);
          } else {
            controls.autoRotateSpeed = defaultSpeed;
            settleFrame = 0;
          }
        };

        settleFrame = requestAnimationFrame(animateReturn);
      };

      const element = host.current;
      element.addEventListener("pointerdown", onPointerDown, { passive: true });
      window.addEventListener("pointerup", onPointerUp, { passive: true });
      window.addEventListener("pointercancel", onPointerUp, { passive: true });

      resizeObserver = new ResizeObserver(() => {
        if (host.current && globe) {
          globe.width(host.current.clientWidth).height(host.current.clientHeight);
        }
      });
      resizeObserver.observe(element);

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
      stopSettling();
      removePointerListeners?.();
      resizeObserver?.disconnect();
      globe?._destructor?.();
      if (host.current) host.current.innerHTML = "";
    };
  }, []);

  return <div ref={host} className="digital-globe" role="img" aria-label="كرة أرضية ثلاثية الأبعاد؛ اسحبها باللمس لتدويرها، ثم تعود لمحورها وتستأنف الدوران تلقائيًا" />;
}
