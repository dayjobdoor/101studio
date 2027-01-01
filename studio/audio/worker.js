// Runs analysis and rendering in workers, so that loading a deck never stalls the one that plays. There are two: splitting
// a song takes about a minute, and the next song must not wait for it.

let lastJobId = 0;
const pendingJobs = new Map();
const workerLanes = [null, null];
const LONG_JOBS = new Set([
	"split",
	"prints",
	"tune",
	"clean",
	"mine",
	"hum",
	"warp",
	"sing",
	"voice-notes",
	"voice-render",
]);

function workerAt(i) {
	if (workerLanes[i] !== null) return workerLanes[i];
	try {
		const worker = (workerLanes[i] = new Worker(
			URL.createObjectURL(
				new Blob(
					[
						WORKER_PRELUDE +
							$("core").textContent +
							"\nonmessage=async e=>{try{const r=await runAudioJob(e.data.m);postMessage({id:e.data.id,r},transferablesOf(r))}catch(x){postMessage({id:e.data.id,x:String(x.message||x)})}}",
					],
					{ type: "text/javascript" },
				),
			),
		));
		worker.onmessage = (event) => {
			const j = pendingJobs.get(event.data.id);
			pendingJobs.delete(event.data.id);
			if (!j) return;
			event.data.x ? j.no(new Error(event.data.x)) : j.ok(event.data.r);
		};
		worker.onerror = () => {
			workerLanes[i] = false;
			for (const [id, job] of pendingJobs)
				if (job.i === i) {
					pendingJobs.delete(id);
					runAudioJob(job.m).then(job.ok, job.no);
				}
		};
	} catch {
		workerLanes[i] = false;
	}
	return workerLanes[i];
}

function runInWorker(job) {
	const i = LONG_JOBS.has(job.kind) ? 1 : 0;
	const worker = workerAt(i);
	if (!worker) return runAudioJob(job);
	return new Promise((ok, no) => {
		const id = ++lastJobId;
		pendingJobs.set(id, { ok, no, m: job, i });
		worker.postMessage({ id, m: job });
	});
}

const WORKER_PRELUDE =
	"class AudioBuffer{constructor(o){Object.assign(this,o);this.c=Array.from({length:o.numberOfChannels},()=>new Float32Array(o.length))}copyToChannel(d,i){this.c[i].set(d)}getChannelData(i){return this.c[i]}}\n";
