import type { Dispatch, SetStateAction } from 'react';
import type { State } from '../state';

export type StepProps = {
  state: State;
  update: Dispatch<SetStateAction<State>>;
  go: (step: State['step']) => void;
};
