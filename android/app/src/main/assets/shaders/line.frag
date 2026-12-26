#include common
uniform vec3 uColor; uniform float uAlpha; uniform float uPx; in float vA; in float vSide;
void main(){
  float a = 1. - smoothstep(0.55*uPx - 0.5, 0.55*uPx + 0.9, abs(vSide));
  fragColor = vec4(nightRed(uColor * uAlpha * vA * a), 1.);
}
