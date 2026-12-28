"use client";
import { useEffect, useRef } from "react";
import { hexToRgb } from "@/lib/color";

/**
 * "Scumble" by GetLayers (getlayers.ai), ported from its single-file master. The field and its
 * motion are theirs; only CONFIG is ours. Colour comes from the owner's photos, so the lift,
 * gamma and glow that would shift those colours are left neutral.
 */
const CONFIG = {
  scale: 0.62, spanX: 1.5, spanY: 1.7, offX: 0, offY: 0, speed: 0.125, turn: 0.038,
  warp: 0.85, warpScale: 1.1, flow: 0.36, roughness: 0.45, lacunarity: 2.05, ease: 0.77,
  veilScale: 2.2, veilLow: 0.2, veilHigh: 0.62, veilDrift: 0.15, sink: 0.42,
  lift: 0, gamma: 1, glow: 0, dither: 1.17, tip: 0.3, shear: -0.15, drag: 0.07, parallax: 0.027,
};
const VERT = `#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.0-1.0,0.0,1.0);}`;
const FRAG = `#version 300 es
precision highp float;
out vec4 fragColor;
uniform vec2 iResolution; uniform float iTime; uniform vec2 iMouse; uniform float uScale;
uniform vec3 uBg,uColorA,uColorB,uColorC,uColorD;
uniform float uSpanX,uSpanY,uOffX,uOffY,uSpeed,uTurn,uWarp,uWarpScale,uFlow,uRoughness,uLacunarity,uEase;
uniform float uVeilScale,uVeilLow,uVeilHigh,uVeilDrift,uSink,uLift,uGamma,uGlow,uDither,uTip,uShear,uDrag,uParallax;
vec2 hash2(vec2 p){p=vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3)));return -1.0+2.0*fract(sin(p)*43758.5453123);}
float snoise(vec2 p){const float K1=0.366025404,K2=0.211324865;vec2 i=floor(p+(p.x+p.y)*K1);vec2 a=p-i+(i.x+i.y)*K2;
float m=step(a.y,a.x);vec2 o=vec2(m,1.0-m);vec2 b=a-o+K2;vec2 c=a-1.0+2.0*K2;
vec3 h=max(0.5-vec3(dot(a,a),dot(b,b),dot(c,c)),0.0);vec3 n=h*h*h*h*vec3(dot(a,hash2(i)),dot(b,hash2(i+o)),dot(c,hash2(i+1.0)));return dot(n,vec3(70.0));}
float fbm(vec2 p){float v=0.0,amp=0.5;for(int i=0;i<4;i++){v+=amp*snoise(p);p*=uLacunarity;amp*=uRoughness;}return v;}
float triDither(vec2 f){float a=fract(sin(dot(f,vec2(12.9898,78.233)))*43758.5453);float b=fract(sin(dot(f+17.0,vec2(12.9898,78.233)))*43758.5453);return (a+b-1.0)/255.0;}
vec2 rot(vec2 p,float a){float s=sin(a),c=cos(a);return mat2(c,-s,s,c)*p;}
void main(){
  vec2 uv=(gl_FragCoord.xy-0.5*iResolution)/iResolution.y; uv*=uScale; vec2 iM=iMouse*uScale; float t=iTime*uSpeed;
  vec2 p=uv-iM*uParallax;
  vec2 q=vec2(fbm(p*uWarpScale+vec2(0.0,t*uFlow)),fbm(p*uWarpScale+vec2(5.2,1.3)-t*uFlow*0.7));
  vec2 g=p+uWarp*q; g+=iM*uTip; g+=vec2(iM.y,iM.x)*uShear; g=rot(g,t*uTurn);
  float u=clamp((g.x-uOffX)/max(0.05,uSpanX)+0.5,0.0,1.0); float v=clamp((g.y-uOffY)/max(0.05,uSpanY)+0.5,0.0,1.0);
  u=mix(u,smoothstep(0.0,1.0,u),uEase); v=mix(v,smoothstep(0.0,1.0,v),uEase);
  vec3 col=mix(mix(uColorA,uColorB,u),mix(uColorC,uColorD,u),v);
  float veil=fbm(g*uVeilScale+vec2(-t*uVeilDrift,t*uVeilDrift*0.7)-iM*uDrag)*0.5+0.5;
  float coat=smoothstep(min(uVeilLow,uVeilHigh-0.01),uVeilHigh,veil);
  col=mix(uBg,col,1.0-uSink*(1.0-coat)); col+=uColorD*uGlow*coat*coat;
  col=pow(clamp(col+uLift,0.0,1.0),vec3(max(0.2,uGamma))); col+=triDither(gl_FragCoord.xy)*uDither;
  fragColor=vec4(clamp(col,0.0,1.0),1.0);
}`;

type Colors = [string, string, string, string, string]; // ground, then the four

export function Wash({ colors }: { colors: Colors }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const target = useRef<number[]>([]);
  const wake = useRef<() => void>(() => {});

  useEffect(() => {
    target.current = colors.flatMap((c) => hexToRgb(c));
    wake.current();
  }, [colors]);

  useEffect(() => {
    const canvas = ref.current!;
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "low-power" });
    if (!gl) return; // the CSS gradient underneath stays visible
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src); gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);
    gl.bindVertexArray(gl.createVertexArray());
    const at = (n: string) => gl.getUniformLocation(prog, n);
    for (const [k, v] of Object.entries(CONFIG)) gl.uniform1f(at("u" + k[0].toUpperCase() + k.slice(1)), v);
    const cols = ["uBg", "uColorA", "uColorB", "uColorC", "uColorD"].map(at);
    const uTime = at("iTime"), uMouse = at("iMouse"), uRes = at("iResolution");

    const still = matchMedia("(prefers-reduced-motion: reduce)");
    const now = [...target.current];
    const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
    let raf = 0, last = 0, clock = 40;

    const resize = () => {
      // A soft field has no detail to lose, so a third of the pixels looks the same and costs far less battery.
      const w = Math.max(1, Math.round(canvas.clientWidth * 0.6)), h = Math.max(1, Math.round(canvas.clientHeight * 0.6));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); }
      gl.uniform2f(uRes, w, h);
    };
    const paint = (dt: number) => {
      const k = still.matches ? 1 : 1 - Math.exp(-dt * 3.2);
      let moving = false;
      target.current.forEach((t, i) => { now[i] += (t - now[i]) * k; if (Math.abs(t - now[i]) > 0.002) moving = true; });
      mouse.x += (mouse.tx - mouse.x) * (1 - Math.exp(-dt * 2)); mouse.y += (mouse.ty - mouse.y) * (1 - Math.exp(-dt * 2));
      cols.forEach((c, i) => gl.uniform3f(c, now[i * 3], now[i * 3 + 1], now[i * 3 + 2]));
      gl.uniform1f(uTime, clock); gl.uniform2f(uMouse, mouse.x, mouse.y);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return moving;
    };
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      if (t - last < 40) return; // about 24 frames a second is plenty for something this slow
      const dt = Math.min(0.1, (t - last) / 1000);
      last = t; clock += dt;
      paint(dt);
    };
    const sync = () => {
      cancelAnimationFrame(raf); raf = 0;
      resize();
      if (still.matches) paint(1);
      else if (document.visibilityState === "visible") raf = requestAnimationFrame(loop);
    };
    wake.current = () => { if (still.matches) paint(1); };
    const aim = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      mouse.tx = (e.clientX / innerWidth - 0.5) * (innerWidth / innerHeight); mouse.ty = 0.5 - e.clientY / innerHeight;
    };
    const ro = new ResizeObserver(sync);
    ro.observe(canvas);
    addEventListener("pointermove", aim, { passive: true });
    document.addEventListener("visibilitychange", sync);
    still.addEventListener("change", sync);
    sync();
    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); wake.current = () => {};
      removeEventListener("pointermove", aim);
      document.removeEventListener("visibilitychange", sync);
      still.removeEventListener("change", sync);
    };
  }, []);

  return (
    <div className="wash" aria-hidden="true">
      <canvas ref={ref} />
    </div>
  );
}
