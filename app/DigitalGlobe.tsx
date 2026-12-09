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
      const makeOrbit = (major: number, minor: number, inclination: number, ascendingNode: number, speed: number, color: string, phase: number) => {
        // Build each orbit as a real 3D ellipse. Its closest point stays outside
        // the globe, so no part of the orbital path cuts through the planet.
        const orbitPlane = new THREE.Group();
        orbitPlane.rotation.order = "YXZ";
        orbitPlane.rotation.set(inclination, ascendingNode, 0);

        const curvePoints: THREE.Vector3[] = [];
        const segments = 512;
        for (let i = 0; i <= segments; i++) {
          const t = (i / segments) * Math.PI * 2;
          curvePoints.push(new THREE.Vector3(
            Math.cos(t) * major,
            Math.sin(t) * minor,
            0
          ));
        }
        const orbitCurve = new THREE.CatmullRomCurve3(curvePoints, true, "centripetal");
        const tube = new THREE.Mesh(
          new THREE.TubeGeometry(orbitCurve, segments, radius * 0.0032, 6, true),
          new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.78,
            depthTest: true,
            depthWrite: false
          })
        );
        orbitPlane.add(tube);

        const satellite = new THREE.Group();
        const core = new THREE.Mesh(
          new THREE.SphereGeometry(radius * 0.022, 20, 20),
          new THREE.MeshBasicMaterial({ color: "#eafff1" })
        );
        const halo = new THREE.Mesh(
          new THREE.SphereGeometry(radius * 0.052, 20, 20),
          new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.20,
            depthWrite: false
          })
        );
        satellite.add(halo, core);
        orbitPlane.add(satellite);

        scene.add(orbitPlane);
        orbitGroups.push(orbitPlane);
        return {
          group: orbitPlane,
          curve: orbitCurve,
          satellite,
          progress: phase,
          speed
        };
      };

      // Every periapsis is beyond the Earth's surface (minor axis > globe radius).
      const orbitTracks = [
        makeOrbit(radius * 1.62, radius * 1.30, 0.92, 0.34, 0.000075, "#55f59b", 0.08),
        makeOrbit(radius * 1.48, radius * 1.20, -0.68, -0.82, -0.000105, "#b0ffd0", 0.56)
      ];
      let last = performance.now();
      const animate = (now: number) => {
        if (disposed) return;
        const delta = Math.min(now - last, 40);
        last = now;
        orbitTracks.forEach(track => {\n          track.progress = (track.progress + track.speed * delta / (Math.PI * 2) + 1) % 1;\n          track.satellite.position.copy(track.curve.getPointAt(track.progress));\n        });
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
