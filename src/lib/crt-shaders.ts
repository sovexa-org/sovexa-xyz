export const GLASS_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}
`;

export const COMPOSITE_FRAGMENT_SHADER = /* glsl */ `
precision highp float;
uniform sampler2D uUI,uWorld,uGlyphs,uIntroLogo;
uniform vec2 uGrid,uSourceSize;
uniform vec4 uRect;
uniform vec3 uIntro;
uniform float uVisibility,uMosaic,uScan;
varying vec2 vUv;
float intensity(vec3 c){return dot(c,vec3(.299,.587,.114));}
void main(){
  vec2 cell=vec2(vUv.x,1.-vUv.y)*uGrid;
  vec3 ui=texture2D(uUI,vUv).rgb;
  vec3 outputColor=ui;
  if(uVisibility>.001&&cell.x>=uRect.x&&cell.x<uRect.x+uRect.z&&cell.y>=uRect.y&&cell.y<uRect.y+uRect.w){
    vec2 index=floor(cell)-uRect.xy;
    vec2 uv=(index+.5)/uRect.zw;uv.y=1.-uv.y;
    vec2 d=1./uSourceSize;
    vec3 s=texture2D(uWorld,uv).rgb;
    s=max(s,texture2D(uWorld,uv+vec2(d.x*3.,0.)).rgb);
    s=max(s,texture2D(uWorld,uv-vec2(d.x*3.,0.)).rgb);
    s=max(s,texture2D(uWorld,uv+vec2(0.,d.y*4.)).rgb);
    s=max(s,texture2D(uWorld,uv-vec2(0.,d.y*4.)).rgb);
    float luminance=clamp(pow(intensity(s)*2.25,.7),0.,1.);
    if(uScan>=0.&&intensity(s)>.008)luminance=min(1.,luminance+.45*(1.-smoothstep(0.,1.3,abs(cell.y-(uRect.y+uScan*uRect.w)))));
    float glyphIndex=floor(luminance*15.99);
    vec2 within=fract(cell);
    float glyph=texture2D(uGlyphs,vec2((glyphIndex+within.x)/16.,1.-within.y)).r;
    float mosaic=step(.1,luminance)*(.35+.65*step(.5,luminance));
    mosaic*=step(.1,within.x)*step(within.x,.9)*step(.05,within.y)*step(within.y,.95);
    float ink=mix(glyph,mosaic,uMosaic);
    vec3 projected=vec3(.91)*ink*(.28+luminance*.85);
    outputColor=max(ui,projected*uVisibility);
  }
  if(uIntro.z>0.){
    vec2 logoUV=(cell-uIntro.xy)/vec2(10.,7.);
    if(logoUV.x>=0.&&logoUV.x<=1.&&logoUV.y>=0.&&logoUV.y<=1.){
      vec3 mark=texture2D(uIntroLogo,vec2(logoUV.x,1.-logoUV.y)).rgb;
      outputColor=max(outputColor,mark*uIntro.z);
    }
  }
  gl_FragColor=vec4(outputColor,1.);
}
`;

export const GLASS_FRAGMENT_SHADER = /* glsl */ `
precision highp float;
uniform sampler2D uTerminal;
uniform vec3 uPhosphor,uBleed,uHaze;
uniform vec2 uResolution,uPointer;
uniform float uTime,uCurvature,uGlow,uGain,uCRT,uBoot;
varying vec2 vUv;
vec3 sampleScreen(vec2 uv){if(uv.x<0.||uv.x>1.||uv.y<0.||uv.y>1.)return vec3(0.);return textureLod(uTerminal,uv,0.).rgb;}
float bloom(vec2 uv,float lod,vec2 texel){
  vec2 o=texel*exp2(lod)*.8;
  float s=textureLod(uTerminal,uv,lod).r*.4;
  s+=textureLod(uTerminal,uv+o,lod).r*.15;
  s+=textureLod(uTerminal,uv-o,lod).r*.15;
  s+=textureLod(uTerminal,uv+vec2(o.x,-o.y),lod).r*.15;
  s+=textureLod(uTerminal,uv+vec2(-o.x,o.y),lod).r*.15;
  return s;
}
vec3 shoulder(vec3 x){return mix(x,.8+.2*(1.-exp(-(x-.8)/.2)),step(.8,x));}
void main(){
  vec2 p=vUv*2.-1.;
  vec2 lens=p;
  lens.x*=1.+p.y*p.y*uCurvature;
  lens.y*=1.+p.x*p.x*uCurvature*.72;
  lens+=uPointer*.009*(1.-min(dot(p,p)*.45,1.));
  vec2 uv=lens*.5+.5;
  vec2 texel=1./vec2(textureSize(uTerminal,0));
  vec3 c=sampleScreen(uv);
  vec2 bleedShift=vec2(texel.x*5.,0.);
  vec2 hazeShift=vec2(texel.x*44.,0.);
  float soft=textureLod(uTerminal,uv,1.).r;
  float near=bloom(uv-bleedShift,2.,texel);
  float mid=bloom(uv-bleedShift,3.5,texel);
  float far=bloom(uv+hazeShift,5.,texel);
  float core=mix(c.r,soft,.2*min(uGlow,1.));
  vec3 bleed=near*mix(uPhosphor,uBleed,.5)*.38+mid*uBleed*.72;
  vec3 haze=far*uHaze*.6;
  c=core*uPhosphor*(1.+.3*uGlow);
  c+=bleed*uGlow*(1.-smoothstep(0.,.8,core)*.2);
  c+=haze*uGlow*(1.-smoothstep(0.,.8,core)*.9);
  c=shoulder(c);
  float lineY=uv.y*min(.5/texel.y,uResolution.y/2.6);
  float field=mod(floor(uTime*30.),2.);
  float stale=mod(floor(lineY)+field,2.);
  float beam=sin(fract(lineY)*3.14159265);
  float scan=(1.-uCRT*(.2*(1.-beam)+.24*stale))*(1.+.19*uCRT);
  float grain=fract(sin(dot(floor(uv*uResolution),vec2(12.9898,78.233))+floor(uTime*12.))*43758.5453);
  c*=scan;
  c*=1.+(grain-.5)*.04*uCRT;
  float edge=clamp((1.-pow(abs(lens.x),7.))*(1.-pow(abs(lens.y),7.)),0.,1.);
  c*=pow(edge,.27)*uGain;
  float aperture=smoothstep(0.,.035,uBoot-abs(vUv.y-.5)*2.);
  c*=aperture;
  if(uv.x<0.||uv.x>1.||uv.y<0.||uv.y>1.)c=vec3(0.);
  gl_FragColor=vec4(c,1.);
}
`;
