#include common
#include refract
uniform mat3 uWorld; uniform mat4 uViewProj;
in vec3 position;
in float aMag; in vec3 aColor;
uniform float uLimit; uniform float uBase; uniform float uK; uniform float uTime; uniform float uTwinkle; uniform float uMaxSize; uniform float uGround; uniform float uClouds; uniform float uBright;
out vec3 vColor; out float vI; out float vSize; out float vHalo;
void main(){
  vec3 d = refract2(normalize(uWorld * position));
  float alt = asin(clamp(d.y, -1., 1.));
  float az = atan(d.x, -d.z);
  float X = airmass(max(alt, 0.3*D2R));
  float m = aMag + uK * X;
  float L = pow(10., -0.4*(m - uLimit));
  // scintillation grows with airmass; each star flickers on its own clock
  float ph = fract(aMag*97.31 + position.x*53.7);
  float scint = 1. + uTwinkle * clamp((X - 1.)/4., 0.08, 1.) * (sin(uTime*(8. + ph*14.) + ph*311.) * 0.5 + sin(uTime*(19. + ph*9.) + ph*71.)*0.3);
  // fade in around the limit so faint stars dust the sky instead of popping
  float vis = smoothstep(0.28, 1.25, L);
  if (uGround > 0.5 && alt < horizonDeg(az)*D2R) vis = 0.;
  if (alt < -0.5*D2R) vis = 0.;
  if (uClouds > 0.5) vis *= 1. - cloudAt(d);
  vI = vis * clamp(0.55 * pow(L, 0.42), 0.0, 3.2) * scint * uBright;
  float s = uBase * (1.0 + 0.62*pow(max(L, 0.), 0.2));
  vSize = clamp(s, 1.1, uMaxSize);
  // only bright stars show colour: faint light is seen by rods
  float sat = clamp((L - 2.) / 30., 0., 1.);
  vColor = mix(vec3(1.), aColor, 0.3 + 0.6*sat);
  vHalo = clamp((L - 25.) / 400., 0., 1.);
  gl_PointSize = vI > 0.002 ? vSize * (3.0 + 3.0*vHalo) : 0.;
  gl_Position = uViewProj * vec4(d, 1.);
}
