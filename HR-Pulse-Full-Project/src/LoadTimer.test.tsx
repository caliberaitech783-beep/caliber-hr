import {act,render,screen,waitFor} from '@testing-library/react';
import {useState} from 'react';
import {afterEach,expect,it} from 'vitest';
import LoadTimer,{LoadWatch,loadTone,noteLoad,secondsText,usualLoad} from './LoadTimer';

afterEach(()=>localStorage.clear());

it('remembers the last five load times in this browser and gives their middle value',()=>{
 expect(usualLoad('a')).toBeNull();
 [50,4,20,22,24,26].forEach(seconds=>noteLoad('a',seconds));
 expect(usualLoad('a')).toBe(22);
 expect(usualLoad('b')).toBeNull();
});

it('is green to 15 s, orange to 40 s and red after, in words too',()=>{
 expect([3,15,16,40,41].map(loadTone)).toEqual(['ok','ok','slow','slow','late']);
 expect(secondsText(0.4)).toBe('under 1 s');
 expect(secondsText(23.6)).toBe('24 s');
 render(<LoadTimer title="Reading" startedAt={Date.now()-50000} limit={60}/>);
 expect(screen.getByRole('timer')).toHaveTextContent('50 s');
 expect(screen.getByText('Still working this out. The page waits up to 60 s.')).toBeInTheDocument();
});

it('puts the timer on a waiting line of a screen it does not own, and says how long it took',async()=>{
 let finish=()=>{};
 function Screen(){const [busy,setBusy]=useState(true);finish=()=>setBusy(false);return busy?<p className="cr-progress" role="status">Working out the HPC salary of Majri OC…</p>:<p>The sheet</p>;}
 render(<LoadWatch selector='.cr-progress[role="status"]' limit={110}><Screen/></LoadWatch>);
 const line=screen.getByText(/Working out the HPC salary/);
 await waitFor(()=>expect(line.querySelector('[role="timer"]')).not.toBeNull());
 act(()=>finish());
 expect(await screen.findByText('Working out the HPC salary of Majri OC: took under 1 s')).toBeInTheDocument();
 expect(usualLoad('Working out the HPC salary of Majri OC')).not.toBeNull();
});

it('does not break when the screen reuses the waiting line for its error',async()=>{
 let fail=()=>{};
 function Screen(){const [error,setError]=useState('');fail=()=>setError('Pulse-II did not answer.');return error?<p className="cr-error" role="alert">{error}</p>:<p className="cr-progress" role="status">Reading the sheet of Majri OC…</p>;}
 render(<LoadWatch selector='.cr-progress[role="status"]' limit={110}><Screen/></LoadWatch>);
 await waitFor(()=>expect(screen.getByRole('timer')).toBeInTheDocument());
 act(()=>fail());
 expect(await screen.findByRole('alert')).toHaveTextContent('Pulse-II did not answer.');
 await waitFor(()=>expect(screen.queryByRole('timer')).toBeNull());
 expect(usualLoad('Reading the sheet of Majri OC')).toBeNull();
});
