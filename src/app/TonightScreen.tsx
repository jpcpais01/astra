import { RoundButton, T } from './parts';
import * as m from './model';
export const TonightScreen = () => <div class="a-sheet-pad"><T s="title" as="h1">Tonight</T><RoundButton i="info" label="About Astra" onClick={() => { m.about.value = true; }} /></div>;
