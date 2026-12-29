// ============================================================
//  WIDOK 3D – dodatek do Planera terenu.
//  Dodaje w oknie mapy (Mapa terenu i Mapa obozu) przycisk „Widok 3D”.
//  Przycisk otwiera nad mapą widok 3D z tym, co jest w tej chwili na planie
//  (także niezapisane zmiany): zdjęcie satelitarne na rzeźbie terenu, granice,
//  drogi, namioty jako modele 3D, bramy, punkty terenu, tryb spaceru.
//
//  Instalacja (w każdym pliku ze skryptem: Planer terenu i Szablon obozu,
//  a także w istniejących plikach obozów, jeśli mają mieć ten przycisk):
//   1. Rozszerzenia → Apps Script → „+” → Skrypt → nazwa: Widok3D → wklej ten plik.
//   2. W funkcji mapaHtml_ zamień ostatnią linię tablicy:
//        '</script></body></html>'
//      na:
//        '</script>' + w3dKlient_() + '</body></html>'
//   3. Zapisz. Nic więcej nie trzeba – dane nie opuszczają przeglądarki,
//      widok 3D dostaje je bezpośrednio z okna mapy.
// ============================================================
const W3D_URL = 'https://projekt-carbonara.github.io/cinquedea-dd/planer-3d/';

function w3dKlient_() {
  return '<script>(function(){' + [
    'var U=' + JSON.stringify(W3D_URL) + ';',
    'var sn=document.getElementById("snap");if(!sn)return;',
    'var b=document.createElement("button");b.id="w3d";b.textContent="Widok 3D";b.title="Pokaż plan w 3D na terenie (zdjęcie satelitarne i rzeźba terenu)";',
    'b.style.cssText="background:#0f5132;border-color:#0f5132;color:#fff;font-weight:600";sn.parentNode.insertBefore(b,sn);',
    'var box=null,fr=null;',
    'function P(p){return [p.lat,p.lng];}',
    'function dane(){var cs=(CTX.camps||[]).map(function(o){var g=gcur(o.id)||{pts:[],cl:false};return {id:o.id,name:o.name,granice:{pts:(g.pts||[]).map(P),closed:!!g.cl}};});',
    ' var c=map.getCenter();',
    ' return JSON.parse(JSON.stringify({v:1,own:CTX.c||"",camps:cs,tents:tents||[],ents:ents||[],pths:pths||[],teren:TR||{areas:[],pois:[]},widok:{lat:c.lat,lng:c.lng,z:map.getZoom()}}));}',
    'function wyslij(){if(fr&&fr.contentWindow)fr.contentWindow.postMessage({typ:"w3d-dane",dane:dane()},"*");}',
    'b.onclick=function(){',
    ' if(!box){box=document.createElement("div");box.style.cssText="position:absolute;left:0;top:0;right:0;bottom:0;z-index:3600;background:#fff";',
    '  fr=document.createElement("iframe");fr.src=U+"?osadzony=1";fr.style.cssText="border:0;width:100%;height:100%;display:block";fr.setAttribute("allow","fullscreen");',
    '  box.appendChild(fr);document.body.appendChild(box);}',
    ' else{box.style.display="block";wyslij();}};',
    'window.addEventListener("message",function(e){if(!fr||e.source!==fr.contentWindow)return;var d=e.data||{};',
    ' if(d.typ==="w3d-gotowy")wyslij();',
    ' if(d.typ==="w3d-zamknij")box.style.display="none";});',
  ].join('') + '})();</script>';
}
