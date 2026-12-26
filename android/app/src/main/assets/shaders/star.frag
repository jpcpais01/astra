#include common
in vec3 vColor; in float vI; in float vCore; in float vGlow;
void main(){
  vec2 p = gl_PointCoord * 2. - 1.;
  float edge = length(p); if (edge > 1.) discard;
  float r = edge * (2.5 + 4.5*vGlow); // in core diameters
  float core = exp(-r*r*3.6);
  // light scattered in the eye and the air, faded out before the sprite ends
  float glow = (0.10*exp(-r*2.1) + 0.055*exp(-r*0.75)) * vGlow * (1. - smoothstep(0.55, 1., edge));
  // the middle of a bright star burns to white, its colour shows around it
  vec3 c = mix(vColor, vec3(1.), 0.65 * core * smoothstep(0.6, 1.1, vI)) * core + vColor * glow;
  c *= vI;
  if (max(c.r, max(c.g, c.b)) < 0.003) discard;
  fragColor = vec4(nightRed(c), 1.);
}
