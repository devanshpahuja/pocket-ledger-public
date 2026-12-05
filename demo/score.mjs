import { writeFile } from "node:fs/promises";

const rate=48000, length=rate*38;
const wave=Buffer.alloc(44+length*2);
wave.write("RIFF");
wave.writeUInt32LE(wave.length-8,4);
wave.write("WAVEfmt ",8);
wave.writeUInt32LE(16,16);
wave.writeUInt16LE(1,20);
wave.writeUInt16LE(1,22);
wave.writeUInt32LE(rate,24);
wave.writeUInt32LE(rate*2,28);
wave.writeUInt16LE(2,32);
wave.writeUInt16LE(16,34);
wave.write("data",36);
wave.writeUInt32LE(length*2,40);

const chords=[[45,52,57,60,64],[41,48,53,57,60],[48,55,60,64,67],[43,50,55,59,62]];
const beat=60/92, bar=beat*4, tau=Math.PI*2;
const hz=midi=>440*2**((midi-69)/12);
const notes=[];
for(let measure=0;measure<=Math.floor(38/bar);measure++){
  const chord=chords[measure%chords.length], start=measure*bar;
  notes.push({start,hz:hz(chord[0]),amp:.095,release:bar+0.5});
  for(const [index,step] of [2,3,4,1,3,4,2,3].entries()){
    notes.push({start:start+index*beat/2,hz:hz(chord[step]),amp:.065,release:0.98});
  }
}
for(const note of notes){
  const from=Math.floor(note.start*rate), to=Math.min(length,from+Math.floor(note.release*rate));
  for(let i=from;i<to;i++){
    const age=(i-from)/rate, time=i/rate, phase=tau*note.hz*age;
    const envelope=Math.min(1,age/.028)*Math.exp(-2.7*age/note.release)*Math.min(1,(note.release-age)/.2);
    const fade=Math.min(1,time/.55,(38-time)/1.35);
    const layer=(Math.sin(phase)+.23*Math.sin(phase*2)+.06*Math.sin(phase*3))*note.amp*envelope*fade;
    const at=44+i*2;
    wave.writeInt16LE(wave.readInt16LE(at)+Math.round(layer*32767),at);
  }
}
await writeFile(new URL("./assets/score.wav",import.meta.url),wave);
