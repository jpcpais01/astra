#include common
uniform vec3 uColor; uniform float uAlpha; in float vA;
void main(){ fragColor = vec4(nightRed(uColor * uAlpha * vA), 1.); }
