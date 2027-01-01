import { useEffect, useRef, useState } from 'react'
import { Modal } from './Modal'

interface Detector { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> }
const BarcodeDetector = (window as unknown as { BarcodeDetector?: new () => Detector }).BarcodeDetector

/** Camera scanning needs a browser feature that Chrome on Android has. USB scanners work everywhere. */
export const canScan = Boolean(BarcodeDetector && navigator.mediaDevices)

export function Scanner({ onScan, onClose }: { onScan: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState<string | null>(null)
  const handle = useRef(onScan)
  handle.current = onScan

  useEffect(() => {
    let stream: MediaStream | undefined
    let stopped = false
    let timer: number | undefined
    const detector = new BarcodeDetector!()
    const look = async () => {
      if (stopped || !video.current) return
      const [found] = await detector.detect(video.current).catch(() => [])
      if (stopped) return
      if (found) return handle.current(found.rawValue)
      timer = window.setTimeout(look, 200)
    }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then(async (s) => {
      stream = s
      if (stopped) return s.getTracks().forEach((t) => t.stop())
      video.current!.srcObject = s
      await video.current!.play()
      void look()
    }).catch(() => setError('The camera could not be opened. Check its permission in your browser.'))
    return () => {
      stopped = true
      window.clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  return (
    <Modal title="Scan a barcode" onClose={onClose}>
      {error ? <p className="error">{error}</p> : <video ref={video} className="camera" muted playsInline />}
    </Modal>
  )
}
