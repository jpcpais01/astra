#include common
#include sky
in vec3 vDir;
uniform mat3 uWorldToGal;
uniform sampler2D uMW; uniform float uMWnl; uniform float uMWon;
uniform float uGround; uniform float uAtmos; uniform float uClouds;

void main(){
  vec3 d = normalize(vDir);
  float alt = asin(clamp(d.y, -1., 1.));
  float az = atan(d.x, -d.z);
  float ext = pow(10., -0.4*uK*airmass(max(alt, 0.5*D2R)));
  float cosSun = dot(d, uSunDir);

  vec3 L = skyNL(d);

  // Milky Way behind the air: physical surface brightness, dimmed by extinction
  if (uMWon > 0.5 && d.y > -0.05) {
    vec3 g = uWorldToGal * d;
    float lon = atan(g.y, g.x); float lat = asin(clamp(g.z, -1., 1.));
    vec2 uv = vec2(0.5 - lon/(2.*PI), 0.5 + lat/PI);
    vec3 mw = pow(textureLod(uMW, vec2(uv.x, 1. - uv.y), 0.).rgb, vec3(2.2));
    // the map carries a grey floor of unresolved faint stars that the sky model already counts
    mw = max(mw - vec3(0.010), vec3(0.));
    // too faint for full colour, to the eye
    mw = mix(vec3(dot(mw, vec3(0.3, 0.55, 0.15))) * vec3(0.94, 0.98, 1.08), mw, 0.45);
    L += mw * uMWnl * ext;
  }

  // sun disc
  if (uSunAlt > -1. && cosSun > cos(0.27*D2R)) L += vec3(1e9) * ext;

  // clouds: lit from below by city light, by the Moon and by twilight
  float c = uClouds > 0.5 ? cloudAt(d) : 0.;
  if (c > 0.) {
    float dome = domeNL(az, max(alt, 0.05));
    float mn = moonNL(vec3(d.x, max(d.y, 0.2), d.z));
    float lit = (uArtNL + dome) * 3.2 + uNatNL * 0.6 + mn * 0.9 + uTwNL * 0.9;
    vec3 cc = (colArt * (uArtNL + dome) * 3.2 + colNat * (uNatNL*0.6 + uTwNL*0.9) + vec3(0.8, 0.85, 1.0) * mn * 0.9) / max(lit, 1e-6);
    float shade = 0.75 + 0.35*fbm(d.xz/(max(d.y,0.02)+0.06)*2.4 + uWind*uCloudTime*1.3);
    L = mix(L, cc * lit * shade, c);
  }

  // ground: hazy distant hills behind darker near land, faintly lit by the sky and towns
  if (uGround > 0.5 && alt < 5.*D2R) {
    float px = max(fwidth(alt), 1e-5);
    float hills = smoothstep(px, -px, alt - hillsDeg(az)*D2R), land = smoothstep(px, -px, alt - landDeg(az)*D2R);
    float lum = (uNatNL + uArtNL*1.4 + domeNL(az, 0.)*0.5 + uTwNL*0.25 + moonNL(vec3(d.x, 0.15, d.z))*0.15) * 0.035;
    vec3 gc = mix(vec3(0.35, 0.32, 0.45), vec3(0.7, 0.55, 0.42), clamp(uArtNL/(uArtNL+uNatNL+1.), 0., 1.));
    vec3 haze = skyNL(normalize(vec3(d.x, 0.05, d.z)));
    L = mix(L, haze * mix(0.16, 0.30, smoothstep(0., 2.*D2R, alt)), hills);
    L = mix(L, mix(gc * lum, haze * 0.05, 0.5) * smoothstep(-0.6, 0., alt), land);
  } else if (alt < 0. && uGround < 0.5) {
    L *= 0.4;
  }

  if (uAtmos < 0.5) L = vec3(uNatNL) * (alt < 0. ? 0.3 : 1.) * vec3(0.5, 0.55, 0.8);

  vec3 col = tonemap(L);
  // a grain of noise finer than one step keeps the dark gradients from banding
  fragColor = vec4(nightRed(toSRGB(col)) + (hash12(gl_FragCoord.xy) - 0.5) / 255. * vec3(1., 1. - uRed, 1. - uRed), 1.);
}
