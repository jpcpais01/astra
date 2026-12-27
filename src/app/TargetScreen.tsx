import { RoundButton, T } from './parts';
import * as m from './model';
export const TargetScreen = ({ id }: { id: string }) => <div class="a-sheet-pad"><RoundButton i="back" label="Back" onClick={() => { m.opened.value = null; }} /><T s="title" as="h1">{m.rankedOf(id)?.target.name}</T></div>;
