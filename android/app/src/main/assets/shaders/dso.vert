#include common
#include refract
uniform mat3 uWorld; uniform mat4 uViewProj;
in vec3 position;
in vec2 aUV; in vec3 aInfo; in vec2 aAxes;
uniform float uPxPerDeg;
out vec2 vUV; out vec3 vInfo; out vec3 vDir; out float vPx;
void main(){
  vec3 d = refract2(normalize(uWorld * position));
  vUV = aUV; vInfo = aInfo; vDir = d;
  vPx = aAxes.y * uPxPerDeg;
  gl_Position = uViewProj * vec4(d, 1.);
}
