import { RoundButton, T } from './parts';
import * as m from './model';
export const GearScreen = () => <div class="a-sheet-pad"><T s="title" as="h1">Gear</T><RoundButton i="info" label="About Astra" onClick={() => { m.about.value = true; }} /></div>;
