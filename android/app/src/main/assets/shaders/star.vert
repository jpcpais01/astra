#include common
#include refract
uniform mat3 uWorld; uniform mat4 uViewProj;
in vec3 position;
in float aMag; in vec3 aColor;
uniform float uLimit; uniform float uBase; uniform float uK; uniform float uTime; uniform float uTwinkle; uniform float uMaxSize; uniform float uGround; uniform float uClouds; uniform float uBright;
out vec3 vColor; out float vI; out float vCore; out float vGlow;
void main(){
  vec3 d = refract2(normalize(uWorld * position));
  float alt = asin(clamp(d.y, -1., 1.));
  float az = atan(d.x, -d.z);
  float X = airmass(max(alt, 0.3*D2R));
  // brightness over the faintest star the eye can reach here
  float over = max(uLimit - aMag - uK * X, -2.4);
  // the stars that make the constellations stay plain to see in a washed-out night sky
  over = max(over, mix(-2.4, (4.8 - aMag)*0.85 - uK*(X - 1.), smoothstep(1., 2.5, uLimit)));
  float ph = fract(aMag*97.31 + position.x*53.7);
  // scintillation grows with airmass; each star flickers on its own clock
  float scint = 1. + uTwinkle * clamp((X - 1.)/4., 0.08, 1.) * (sin(uTime*(8. + ph*14.) + ph*311.) * 0.5 + sin(uTime*(19. + ph*9.) + ph*71.)*0.3);
  // stars just past the limit still dust the sky, as they do at the edge of vision
  float vis = smoothstep(-2.4, -0.4, over);
  if (uGround > 0.5 && alt < horizonDeg(az)*D2R) vis = 0.;
  if (alt < -0.5*D2R) vis = 0.;
  if (uClouds > 0.5) vis *= 1. - cloudAt(d);
  // a point's brightness first fills in, then spills into size and glow, the way film and the eye render it
  float core = uBase * (0.95 + 0.22*over + 0.040*over*over);
  float peak = over < 0. ? 0.42*exp(0.75*over) : 0.42 + 0.26*over;
  // stars smaller than a pixel keep their light but not their size
  float least = 1.15; if (core < least) { peak *= core*core/(least*least); core = least; }
  vCore = min(core, uMaxSize);
  vI = vis * clamp(peak, 0., 1.25) * scint * uBright;
  vGlow = smoothstep(2.2, 6.5, over);
  // only bright stars show colour: faint light is seen by rods
  float sat = smoothstep(0.5, 4., over);
  vec3 tint = aColor*aColor;
  vColor = mix(vec3(0.86, 0.91, 1.), tint / max(max(tint.r, tint.g), tint.b), 0.15 + 0.7*sat);
  gl_PointSize = vI > 0.004 ? vCore * (5. + 9.*vGlow) : 0.;
  gl_Position = uViewProj * vec4(d, 1.);
}
