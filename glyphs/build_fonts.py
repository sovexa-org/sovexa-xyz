"""Original VovaWare display font generator. pip install fonttools shapely brotli"""
from pathlib import Path
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.ttLib import TTFont
from shapely.geometry import LineString, Polygon
from shapely.ops import unary_union
from shapely.geometry.polygon import orient
# Coordinates on a 6 x 7 engineering grid, baseline at y=0.
G={
'A':'0,0 0,4 3,7 6,4 6,0|0,3 6,3','B':'0,0 0,7 4.5,7 6,5.5 6,4.5 4.5,3.5 0,3.5|4.5,3.5 6,2.5 6,1 5,0 0,0','C':'6,6 5,7 1,7 0,6 0,1 1,0 5,0 6,1','D':'0,0 0,7 4.5,7 6,5.5 6,1.5 4.5,0 0,0','E':'6,7 0,7 0,0 6,0|0,3.5 5,3.5','F':'6,7 0,7 0,0|0,3.5 5,3.5','G':'6,6 5,7 1,7 0,6 0,1 1,0 5,0 6,1 6,3 3.5,3','H':'0,0 0,7|6,0 6,7|0,3.5 6,3.5','I':'1,7 5,7|3,7 3,0|1,0 5,0','J':'6,7 6,1 5,0 1,0 0,1 0,2','K':'0,0 0,7|6,7 0,3 6,0','L':'0,7 0,0 6,0','M':'0,0 0,7 3,3.5 6,7 6,0','N':'0,0 0,7 6,0 6,7','O':'1,0 0,1 0,6 1,7 5,7 6,6 6,1 5,0 1,0','P':'0,0 0,7 5,7 6,6 6,4 5,3 0,3','Q':'1,0 0,1 0,6 1,7 5,7 6,6 6,1 5,0 1,0|3.8,2 6.5,-.5','R':'0,0 0,7 5,7 6,6 6,4 5,3 0,3|3.5,3 6,0','S':'6,6 5,7 1,7 0,6 0,4.5 1,3.5 5,3.5 6,2.5 6,1 5,0 1,0 0,1','T':'0,7 6,7|3,7 3,0','U':'0,7 0,1 1,0 5,0 6,1 6,7','V':'0,7 3,0 6,7','W':'0,7 1.2,0 3,3.8 4.8,0 6,7','X':'0,7 6,0|0,0 6,7','Y':'0,7 3,3.5 6,7|3,3.5 3,0','Z':'0,7 6,7 0,0 6,0',
'0':'1,0 0,1 0,6 1,7 5,7 6,6 6,1 5,0 1,0|1,1 5,6','1':'1,5 3,7 3,0|1,0 5,0','2':'0,6 1,7 5,7 6,6 6,5 0,0 6,0','3':'0,7 5,7 6,6 6,4.5 5,3.5 2,3.5|5,3.5 6,2.5 6,1 5,0 0,0','4':'0,7 0,3 6,3|5,7 5,0','5':'6,7 0,7 0,3.5 5,3.5 6,2.5 6,1 5,0 0,0','6':'6,6 5,7 1,7 0,6 0,1 1,0 5,0 6,1 6,2.5 5,3.5 0,3.5','7':'0,7 6,7 2,0','8':'1,3.5 0,4.5 0,6 1,7 5,7 6,6 6,4.5 5,3.5 1,3.5 0,2.5 0,1 1,0 5,0 6,1 6,2.5 5,3.5','9':'6,3.5 1,3.5 0,4.5 0,6 1,7 5,7 6,6 6,1 5,0 1,0 0,1',
'a':'0,4 1,5 5,5 6,4 6,0|6,2.7 1,2.7 0,1.7 0,1 1,0 6,0','b':'0,7 0,0 5,0 6,1 6,4 5,5 0,5','c':'6,4 5,5 1,5 0,4 0,1 1,0 5,0 6,1','d':'6,7 6,0 1,0 0,1 0,4 1,5 6,5','e':'0,2.5 6,2.5 6,4 5,5 1,5 0,4 0,1 1,0 6,0','f':'2,0 2,6 3,7 6,7|0,5 5,5','g':'6,5 1,5 0,4 0,1 1,0 6,0|6,5 6,-1.5 5,-2.5 1,-2.5','h':'0,7 0,0|0,5 5,5 6,4 6,0','i':'3,0 3,5|3,7 3,7.1','j':'4,5 4,-1.5 3,-2.5 1,-2.5|4,7 4,7.1','k':'0,7 0,0|6,5 0,2.5 6,0','l':'2,7 2,1 3,0 5,0','m':'0,0 0,5 2.5,5 3,4 3,0|3,4 4,5 5,5 6,4 6,0','n':'0,0 0,5 5,5 6,4 6,0','o':'1,0 0,1 0,4 1,5 5,5 6,4 6,1 5,0 1,0','p':'0,-2.5 0,5 5,5 6,4 6,1 5,0 0,0','q':'6,-2.5 6,5 1,5 0,4 0,1 1,0 6,0','r':'0,0 0,5 4.5,5 6,4','s':'6,5 1,5 0,4 0,3.5 1,2.5 5,2.5 6,1.5 6,1 5,0 0,0','t':'2,7 2,1 3,0 6,0|0,5 5,5','u':'0,5 0,1 1,0 6,0 6,5','v':'0,5 3,0 6,5','w':'0,5 1,0 3,3 5,0 6,5','x':'0,5 6,0|0,0 6,5','y':'0,5 3,0|6,5 1.5,-2.5','z':'0,5 6,5 0,0 6,0',
'.':'3,0 3.1,0',',':'3,0 2,-1.4',':':'3,0 3.1,0|3,4 3.1,4',';':'3,0 2,-1.4|3,4 3.1,4','!':'3,7 3,2|3,0 3.1,0','?':'0,6 1,7 5,7 6,6 6,5 3,3 3,2|3,0 3.1,0','-':'1,3 5,3','_':'0,-1 6,-1','+':'0,3.5 6,3.5|3,0.5 3,6.5','=':'0,2 6,2|0,5 6,5','/':'0,-1 6,7','\\':'0,7 6,-1','(':'4,7 2,5 2,1 4,-1',')':'2,7 4,5 4,1 2,-1','[':'4,7 2,7 2,-1 4,-1',']':'2,7 4,7 4,-1 2,-1','<':'5,6 1,3 5,0','>':'1,6 5,3 1,0','"':'2,7 2,5|4,7 4,5',"'":'3,7 3,5','`':'2,7 4,5','*':'3,7 3,2|0,6 6,3|0,3 6,6','#':'2,0 3,7|4,0 5,7|0,2 6,2|0,5 6,5','$':'6,6 5,7 1,7 0,6 0,4.5 1,3.5 5,3.5 6,2.5 6,1 5,0 0,0|3,-1 3,8','%':'0,0 6,7|0,7 2,7 2,5 0,5 0,7|4,2 6,2 6,0 4,0 4,2','&':'6,0 0,5 0,6 1,7 3,7 4,6 4,5 0,2 0,1 1,0 3,0 6,3','@':'6,0 1,0 0,1 0,6 1,7 5,7 6,6 6,2 3,2 2,3 2,4 3,5 5,5 5,2','^':'0,4 3,7 6,4','|':'3,-1 3,7','~':'0,3 1,4 2,4 4,2 5,2 6,3','{':'5,7 3,7 2,6 2,4 1,3 2,2 2,0 3,-1 5,-1','}':'1,7 3,7 4,6 4,4 5,3 4,2 4,0 3,-1 1,-1'}

def shape(s,w):
    if not s:return []
    geom=unary_union([LineString([tuple(float(v) for v in p.split(',')) for p in seg.split()]).buffer(w/2,cap_style=2,join_style=2,mitre_limit=2) for seg in s.split('|')])
    return [geom] if geom.geom_type=='Polygon' else list(geom.geoms)
def contours(s,w):
    for p in shape(s,w):
        p=orient(p,sign=-1)
        for ring in [p.exterior,*p.interiors]:
            yield [(round(x*100+90),round(y*100)) for x,y in list(ring.coords)[:-1]]
def draw(p,s,w):
    for pts in contours(s,w):
        p.moveTo(pts[0]); [p.lineTo(pt) for pt in pts[1:]]; p.closePath()

def build(out):
    out.mkdir(parents=True,exist_ok=True)
    for style,w,weight in [('Regular',.62,400),('Medium',.82,500),('Bold',1.04,700)]:
        cmap={ord(c):f'uni{ord(c):04X}' for c in G}; cmap[32]='space'; cmap[0xE000]='vovawareIcon'
        order=['.notdef','space']+[cmap[ord(c)] for c in G]+['vovawareIcon']; mapping={cmap[ord(c)]:s for c,s in G.items()}; mapping['.notdef']='0,0 0,7 6,7 6,0 0,0'; mapping['space']=''
        metrics={g:(780,0) for g in order}; metrics['space']=(390,0)
        def icon(p):
            # Simplified monoline-compatible original mark, even-odd contours.
            outer=[(20,350),(80,510),(260,610),(390,630),(520,610),(700,510),(760,350),(700,190),(520,90),(390,70),(260,90),(80,190)]
            holes=[[(130,390),(250,510),(390,540),(530,510),(650,390),(510,365),(390,200),(270,365)],[(130,310),(255,300),(350,155),(250,170),(150,230)],[(650,310),(630,230),(530,170),(430,155),(525,300)]]
            for pts in [outer,*[list(reversed(h)) if Polygon(h).exterior.is_ccw==Polygon(outer).exterior.is_ccw else h for h in holes]]:
                p.moveTo(pts[0]);[p.lineTo(x) for x in pts[1:]];p.closePath()
        for isttf in [True,False]:
            fb=FontBuilder(1000,isTTF=isttf);fb.setupGlyphOrder(order);fb.setupCharacterMap(cmap); glyphs={}; m={}
            for g in order:
                p=TTGlyphPen(None) if isttf else T2CharStringPen(metrics[g][0],None)
                if g=='vovawareIcon':icon(p)
                else:draw(p,mapping[g],w)
                glyphs[g]=p.glyph() if isttf else p.getCharString()
                if isttf:
                    glyphs[g].recalcBounds(None);m[g]=(metrics[g][0],getattr(glyphs[g],'xMin',0))
                else:m[g]=metrics[g]
            if isttf:fb.setupGlyf(glyphs)
            else:fb.setupCFF('VovaWare-'+style,{'FullName':'VovaWare '+style,'FamilyName':'VovaWare','Weight':style},glyphs,{})
            fb.setupHorizontalMetrics(m);fb.setupHorizontalHeader(ascent=850,descent=-300)
            fb.setupNameTable({'familyName':'VovaWare','styleName':style,'uniqueFontIdentifier':'VovaWare-'+style+'-1.0','fullName':'VovaWare '+style,'psName':'VovaWare-'+style,'version':'Version 1.0'})
            fb.setupOS2(sTypoAscender=850,sTypoDescender=-300,usWinAscent=900,usWinDescent=320,usWeightClass=weight,fsSelection=32 if weight==700 else 64 if weight==400 else 0);fb.setupPost();fb.setupMaxp();fb.font['head'].macStyle=1 if weight==700 else 0
            path=out/('VovaWare-'+style+('.ttf' if isttf else '.otf'));fb.save(path)
            if isttf:
                font=TTFont(path);font.flavor='woff2';font.save(out/('VovaWare-'+style+'.woff2'))
if __name__=='__main__':
    import sys
    build(Path(sys.argv[1]) if len(sys.argv)>1 else Path('fonts'))
