import { layers, lowFx, type Layers } from '../state';
import { glassTrack } from './TopBar';

const ITEMS: [keyof Layers, string][] = [['constellations', 'Lines'], ['labels', 'Labels'], ['dso', 'Deep sky'], ['planets', 'Planets'], ['milkyway', 'Milky Way'], ['clouds', 'Clouds'], ['atmosphere', 'Air'], ['ground', 'Ground'], ['grid', 'Grid']];

export function LayerBar() {
  const L = layers.value;
  return (
    <div class="layerbar glass pill hi" onPointerMove={glassTrack}>
      {ITEMS.map(([k, label]) => (
        <button class={`chip${L[k] ? ' on' : ''}`} onClick={() => (layers.value = { ...L, [k]: !L[k] })}><i />{label}</button>
      ))}
      <button class={`chip${lowFx.value ? ' on' : ''}`} title="Turn off glass blur for slower GPUs" onClick={() => (lowFx.value = !lowFx.value)}><i />Lite</button>
    </div>
  );
}
