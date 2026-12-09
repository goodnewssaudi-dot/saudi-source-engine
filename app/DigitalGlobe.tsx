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
    let frame = 0;
    let resizeObserver: ResizeObserver | undefined;
    let orbitGroups: THREE.Group[] = [];

    const start = async () => {
      const [{ default: GlobeCtor }] = await Promise.all([import("globe.gl")]);
      if (disposed || !host.current) return;

      const topo = world as unknown as { objects: { countries: unknown } };
      const countries = feature(topo as never, topo.objects.countries as never) as unknown as { features: Array<{ geometry: unknown; properties?: Record<string, unknown> }> };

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

      globe.controls().autoRotate = true;
      globe.controls().autoRotateSpeed = 0.32;
      globe.controls().enableZoom = false;
      globe.controls().enablePan = false;
      globe.controls().enableRotate = false;
      globe.enablePointerInteraction(false);

      const scene = globe.scene();
      const radius = globe.getGlobeRadius();
      const makeOrbit = (major: number, minor: number, tiltX: number, tiltY: number, speed: number, color: string) => {
        const group = new THREE.Group();
        group.rotation.set(tiltX, tiltY, 0);
        const points: THREE.Vector3[] = [];
        for (let i = 0; i < 240; i++) {
          const t = (i / 240) * Math.PI * 2;
          points.push(new THREE.Vector3(Math.cos(t) * major, Math.sin(t) * minor, 0));
        }
        const curve = new THREE.BufferGeometry().setFromPoints(points);
        const line = new THREE.LineLoop(curve, new THREE.LineBasicMaterial({
          color, transparent: true, opacity: 0.72, depthTest: true, depthWrite: false
        }));
        group.add(line);

        const satellite = new THREE.Mesh(
          new THREE.SphereGeometry(radius * 0.025, 16, 16),
          new THREE.MeshStandardMaterial({
            color: "#d8ffe7",
            emissive: color,
            emissiveIntensity: 2.2,
            roughness: 0.25,
            metalness: 0.1
          })
        );
        satellite.position.set(major, 0, 0);
        group.add(satellite);

        const glow = new THREE.Mesh(
          new THREE.SphereGeometry(radius * 0.055, 16, 16),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.17, depthWrite: false })
        );
        satellite.add(glow);
        scene.add(group);
        orbitGroups.push(group);
        return speed;
      };

      const speeds = [
        makeOrbit(radius * 1.34, radius * 0.48, 0.78, 0.28, 0.00022, "#55f59b"),
        makeOrbit(radius * 1.48, radius * 0.31, -0.62, -0.42, -0.00016, "#b0ffd0")
      ];

      let last = performance.now();
      const animate = (now: number) => {
        if (disposed) return;
        const delta = Math.min(now - last, 40);
        last = now;
        orbitGroups.forEach((group, i) => { group.rotation.z += speeds[i] * delta; });
        frame = requestAnimationFrame(animate);
      };
      frame = requestAnimationFrame(animate);

      resizeObserver = new ResizeObserver(() => {
        if (host.current && globe) {
          globe.width(host.current.clientWidth).height(host.current.clientHeight);
        }
      });
      resizeObserver.observe(host.current);
    };

    start().catch(() => {
      if (host.current) host.current.dataset.failed = "true";
    });

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      resizeObserver?.disconnect();
      orbitGroups.forEach(group => {
        group.traverse(obj => {
          if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
            obj.geometry.dispose();
            const material = obj.material;
            if (Array.isArray(material)) material.forEach(m => m.dispose());
            else material.dispose();
          }
        });
        globe?.scene()?.remove(group);
      });
      globe?._destructor?.();
      if (host.current) host.current.innerHTML = "";
    };
  }, []);

  return <div ref={host} className="digital-globe" role="img" aria-label="كرة أرضية ثلاثية الأبعاد بقارات حقيقية ومدارات متحركة" />;
}
