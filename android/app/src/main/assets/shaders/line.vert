#include common
#include refract
// a line piece as a thin quad, so it is smooth and equally wide on every phone
uniform mat3 uWorld; uniform mat4 uViewProj; uniform vec2 uViewport; uniform float uPx; uniform float uPxPerDeg;
in vec3 position; in vec3 aOther; in float aSide; /* ±1 at the near end, ±2 at the far end */ in float aEnd;
uniform float uGround;
out float vA; out float vSide;
void main(){
  vec3 d = refract2(normalize(uWorld * position)), o = refract2(normalize(uWorld * aOther));
  float alt = asin(clamp(d.y, -1., 1.));
  vA = smoothstep(0., 5.*D2R, alt);
  // stop short of the stars it joins
  vA *= smoothstep(5., 13., aEnd * uPxPerDeg / uPx);
  vec4 a = uViewProj * vec4(d, 1.), b = uViewProj * vec4(o, 1.);
  float w = 0.55*uPx + 1.;
  if (a.w > 0.01 && b.w > 0.01) {
    vec2 t = (b.xy/b.w - a.xy/a.w) * uViewport; t = length(t) > 1e-4 ? normalize(t) : vec2(1., 0.);
    a.xy += vec2(-t.y, t.x) * sign(aSide) * w * 2. / uViewport * a.w;
  } else vA = 0.;
  // seen from the far end left and right swap
  vSide = (abs(aSide) > 1.5 ? -sign(aSide) : aSide) * w;
  gl_Position = a;
}
