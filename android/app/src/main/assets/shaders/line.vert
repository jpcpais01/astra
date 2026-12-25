#include common
#include refract
uniform mat3 uWorld; uniform mat4 uViewProj;
in vec3 position;
uniform float uGround;
out float vA;
void main(){
  vec3 d = refract2(normalize(uWorld * position));
  float alt = asin(clamp(d.y, -1., 1.));
  vA = smoothstep(-1.*D2R, 2.*D2R, alt);
  gl_Position = uViewProj * vec4(d, 1.);
}
