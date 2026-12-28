#include common
in vec2 vUv;
uniform sampler2D uTex; uniform vec3 uSunV; uniform vec3 uNorthV; uniform vec3 uToCamV; uniform float uGain; uniform float uEarthshine; uniform float uAlpha; uniform vec3 uTint;
uniform float uQuad; uniform sampler2D uRing; uniform float uHasRing; uniform vec2 uRingR; uniform float uOcc;
vec3 tm(vec3 lit){ return 1. - exp(-lit * uGain); }
void main(){
  vec2 q = vUv * uQuad; // in body radii
  float r2 = dot(q, q);
  vec3 S = normalize(uSunV);
  vec4 body = vec4(0.);
  float zs = 0.;
  if (r2 <= 1.) {
    zs = sqrt(1. - r2);
    vec3 n = vec3(q, zs); // view space, z toward camera
    vec3 N = normalize(uNorthV - dot(uNorthV, uToCamV) * uToCamV);
    vec3 Z = uToCamV;
    vec3 E = normalize(cross(N, Z));
    float lat = asin(clamp(dot(n, N), -1., 1.));
    float lon = atan(dot(n, E), dot(n, Z));
    vec3 albedo = pow(texture(uTex, vec2(0.5 + lon/(2.*PI), 0.5 - lat/PI)).rgb, vec3(2.2)) * uTint;
    float lam = max(dot(n, S), 0.);
    // the rings' shadow on the globe
    if (uHasRing > 0.5 && abs(dot(S, uNorthV)) > 1e-3) {
      float t = -dot(n, uNorthV) / dot(S, uNorthV);
      if (t > 0.) { float rr = length(n + S*t); float u = (rr - uRingR.x) / (uRingR.y - uRingR.x);
        if (u > 0. && u < 1.) lam *= 1. - 0.85 * texture(uRing, vec2(u, 0.5)).a; }
    }
    float limb = 0.55 + 0.45*n.z;
    vec3 lit = albedo * (lam * limb + uEarthshine);
    float edge = smoothstep(1., 0.97, r2);
    vec3 c = toSRGB(tm(lit));
    // by night the dark limb hides what is behind it; by day the bright sky shows through the unlit side
    float a = mix(clamp(dot(c, vec3(.3, .5, .2)) * 5., 0., 1.), 1., uOcc);
    body = vec4(c, a) * edge;
  }
  vec4 ring = vec4(0.);
  float zr = -1e9;
  if (uHasRing > 0.5 && abs(uNorthV.z) > 1e-4) {
    zr = -(q.x*uNorthV.x + q.y*uNorthV.y) / uNorthV.z;
    vec3 P = vec3(q, zr);
    float rr = length(P);
    float u = (rr - uRingR.x) / (uRingR.y - uRingR.x);
    if (u > 0. && u < 1.) {
      vec4 rt = texture(uRing, vec2(u, 0.5));
      // lit face vs unlit face, and the globe's shadow across the rings
      float face = dot(S, uNorthV) * dot(uToCamV, uNorthV) > 0. ? 1. : 0.25;
      float b = dot(P, S); float c = dot(P, P) - 1.; float shadow = (b < 0. && b*b - c > 0.) ? 0.08 : 1.;
      vec3 lit = pow(rt.rgb, vec3(2.2)) * 0.9 * face * shadow;
      ring = vec4(toSRGB(tm(lit)), 1.) * rt.a;
    }
  }
  vec4 col;
  if (r2 <= 1. && zr < zs) col = body;              // globe in front of the ring
  else col = ring + body * (1. - ring.a);           // ring crosses in front (or no globe here)
  if (col.a < 0.004) discard;
  fragColor = vec4(nightRed(col.rgb), col.a) * uAlpha;
}
