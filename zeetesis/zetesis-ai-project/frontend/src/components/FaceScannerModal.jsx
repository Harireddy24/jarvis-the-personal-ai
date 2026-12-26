import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ScanFace,
  X,
} from 'lucide-react';
import {
  detectSingleDescriptor,
  loadFaceModels,
  stopMediaStream,
} from '../utils/faceRecognition';

export default function FaceScannerModal({
  mode = 'login', // 'login' | 'enroll'
  email = '',
  onCaptureSuccess,
  onClose,
}) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const onCaptureSuccessRef = useRef(onCaptureSuccess);

  useEffect(() => {
    onCaptureSuccessRef.current = onCaptureSuccess;
  }, [onCaptureSuccess]);

  const [phase, setPhase] = useState('initializing'); // initializing | scanning | verifying | error | done
  const [statusText, setStatusText] = useState(
    'Loading neural face recognition models...'
  );
  const [progressCount, setProgressCount] = useState(0);
  const [faceDetected, setFaceDetected] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [retryKey, setRetryKey] = useState(0);
  const [cameraDevices, setCameraDevices] = useState([]);
  const [selectedCameraId, setSelectedCameraId] = useState('');
  const [activeCameraId, setActiveCameraId] = useState('');
  const [activeCameraName, setActiveCameraName] = useState('');

  const targetSamples = mode === 'enroll' ? 3 : 1;

  useEffect(() => {
    let cancelled = false;
    let loopTimer = null;

    async function startScanner() {
      setPhase('initializing');
      setErrorMsg('');
      setProgressCount(0);
      setFaceDetected(false);

      if (!navigator.mediaDevices?.getUserMedia) {
        setPhase('error');
        setErrorMsg(
          'Webcam access requires HTTPS or localhost in this browser. Open http://localhost:5173 or grant camera permission.'
        );
        return;
      }

      try {
        setStatusText('Loading local Face ID neural models...');
        await loadFaceModels();
        if (cancelled) return;

        setStatusText('Starting camera...');
        const stream = await navigator.mediaDevices.getUserMedia({
          video: selectedCameraId
            ? {
                deviceId: { exact: selectedCameraId },
                width: { ideal: 640 },
                height: { ideal: 480 },
              }
            : {
                facingMode: 'user',
                width: { ideal: 640 },
                height: { ideal: 480 },
              },
          audio: false,
        });

        if (cancelled) {
          stopMediaStream(stream);
          return;
        }

        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) throw new Error('Camera preview is unavailable.');
        video.srcObject = stream;
        await video.play();
        const activeTrack = stream.getVideoTracks()[0];
        setActiveCameraId(activeTrack?.getSettings().deviceId || '');
        setActiveCameraName(activeTrack?.label || '');
        const availableCameras = (await navigator.mediaDevices.enumerateDevices())
          .filter((device) => device.kind === 'videoinput')
          .map((device, index) => ({
            deviceId: device.deviceId,
            label: device.label || `Camera ${index + 1}`,
          }));
        setCameraDevices(availableCameras);

        setPhase('scanning');
        setStatusText(
          mode === 'enroll'
            ? 'Center your face in the frame to enroll Face ID...'
            : 'Look directly at the camera to sign in...'
        );

        const captured = [];
        let lastCaptureAt = 0;
        const scanStartedAt = Date.now();
        let cameraHintShown = false;

        const scanTick = async () => {
          if (cancelled) return;
          try {
            const result = await detectSingleDescriptor(videoRef.current);
            if (cancelled) return;

            if (result && result.score >= 0.58) {
              setFaceDetected(true);
              const now = Date.now();
              if (now - lastCaptureAt >= 450) {
                captured.push(result.descriptor);
                lastCaptureAt = now;
                setProgressCount(captured.length);
                setStatusText(
                  mode === 'enroll'
                    ? `Captured biometric frame ${captured.length}/${targetSamples} — hold steady...`
                    : 'Face locked — verifying identity...'
                );

                if (captured.length >= targetSamples) {
                  setPhase('verifying');
                  stopMediaStream(streamRef.current);
                  streamRef.current = null;

                  const payload = mode === 'enroll' ? captured : captured[0];
                  await onCaptureSuccessRef.current(payload);
                  if (!cancelled) {
                    setPhase('done');
                  }
                  return;
                }
              }
            } else {
              setFaceDetected(false);
              if (captured.length === 0) {
                const waitingForFace = Date.now() - scanStartedAt > 8000;
                if (waitingForFace && !cameraHintShown) {
                  cameraHintShown = true;
                  setStatusText(
                    'No face detected. Check the camera preview or select another camera.'
                  );
                } else if (!waitingForFace) {
                  setStatusText(
                    'Position your face clearly inside the circle with good lighting...'
                  );
                }
              }
            }
          } catch (err) {
            if (!cancelled) {
              stopMediaStream(streamRef.current);
              streamRef.current = null;
              setPhase('error');
              setErrorMsg(err?.message || 'Face verification failed.');
              return;
            }
          }

          if (!cancelled) {
            loopTimer = setTimeout(scanTick, 220);
          }
        };

        loopTimer = setTimeout(scanTick, 350);
      } catch (err) {
        if (cancelled) return;
        stopMediaStream(streamRef.current);
        streamRef.current = null;
        setPhase('error');
        if (err?.name === 'NotAllowedError') {
          setErrorMsg(
            'Camera permission was denied. Allow camera access in your browser address bar and click Retry.'
          );
        } else if (err?.name === 'NotFoundError') {
          setErrorMsg('No webcam/camera was detected on this device.');
        } else {
          setErrorMsg(err?.message || 'Unable to start face recognition scanner.');
        }
      }
    }

    startScanner();

    return () => {
      cancelled = true;
      if (loopTimer) clearTimeout(loopTimer);
      stopMediaStream(streamRef.current);
      streamRef.current = null;
    };
  }, [mode, retryKey, selectedCameraId, targetSamples]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-md">
      <div className="jarvis-card relative w-full max-w-md rounded-3xl border border-cyan-500/35 p-6 shadow-cyanGlow">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Face ID scanner"
          className="absolute right-4 top-4 rounded-xl border border-slate-700 p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mb-4 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-300">
            <ScanFace className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-white">
              {mode === 'enroll'
                ? 'Enroll ZETESIS AI Face ID'
                : 'Face Recognition Sign-In'}
            </h3>
            <p className="text-xs text-slate-400">
              {email
                ? `Target account: ${email}`
                : mode === 'enroll'
                ? 'Scanning 3 biometric frames for accurate recognition'
                : 'Matching live camera against enrolled Face ID'}
            </p>
          </div>
        </div>

        <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-black aspect-[4/3]">
          <video
            ref={videoRef}
            playsInline
            muted
            className="h-full w-full -scale-x-100 object-cover"
          />

          {/* HUD Reticle Overlay */}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div
              className={`h-48 w-40 rounded-full border-2 transition-colors duration-300 ${
                phase === 'error'
                  ? 'border-red-400/70'
                  : faceDetected
                  ? 'border-emerald-400 shadow-[0_0_24px_rgba(52,211,153,0.45)]'
                  : 'border-cyan-400/60 border-dashed'
              }`}
            />
          </div>

          {(phase === 'initializing' || phase === 'verifying') && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/65 text-cyan-200">
              <Loader2 className="h-7 w-7 animate-spin text-cyan-400" />
              <span className="px-4 text-center text-xs font-medium">
                {statusText}
              </span>
            </div>
          )}

          {phase === 'done' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-emerald-950/75 text-emerald-200">
              <CheckCircle2 className="h-9 w-9 text-emerald-400" />
              <span className="text-sm font-semibold">Verified!</span>
            </div>
          )}
        </div>

        {activeCameraName.toLowerCase().includes('virtual') && (
          <div className="mt-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-amber-200">
            Virtual camera active: {activeCameraName}.{' '}
            {cameraDevices.length > 1
              ? 'If this shows a camera-off icon, select your physical webcam from the Camera list.'
              : 'No other camera is available to this browser. Connect or enable your physical webcam, then retry.'}
          </div>
        )}

        {cameraDevices.length > 1 && phase === 'scanning' && (
          <label className="mt-3 flex items-center gap-3 text-xs text-slate-400">
            <span className="shrink-0">Camera</span>
            <select
              value={selectedCameraId || activeCameraId}
              onChange={(event) => setSelectedCameraId(event.target.value)}
              className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
            >
              {cameraDevices.map((device) => (
                <option key={device.deviceId} value={device.deviceId}>
                  {device.label}
                </option>
              ))}
            </select>
          </label>
        )}

        {mode === 'enroll' && phase === 'scanning' && (
          <div className="mt-3 flex items-center gap-2">
            {[1, 2, 3].map((step) => (
              <div
                key={step}
                className={`h-1.5 flex-1 rounded-full transition-colors ${
                  progressCount >= step ? 'bg-emerald-400' : 'bg-slate-800'
                }`}
              />
            ))}
          </div>
        )}

        {phase === 'error' ? (
          <div className="mt-4 space-y-3">
            <div className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span>{errorMsg}</span>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setRetryKey((k) => k + 1)}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 py-2 text-xs font-semibold text-white hover:brightness-110"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry Face Scan</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-4 flex items-center justify-between text-xs text-slate-400">
            <span className="flex items-center gap-1.5">
              <Camera className="h-3.5 w-3.5 text-cyan-400" />
              <span>{statusText}</span>
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
