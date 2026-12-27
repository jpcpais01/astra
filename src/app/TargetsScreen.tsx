import { RoundButton, T } from './parts';
import * as m from './model';
export const TargetsScreen = () => <div class="a-sheet-pad"><T s="title" as="h1">Targets</T><RoundButton i="info" label="About Astra" onClick={() => { m.about.value = true; }} /></div>;
