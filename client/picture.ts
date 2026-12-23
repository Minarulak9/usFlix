import { useEffect, useState } from 'react'
import type { Picture } from '../shared/room'

// Drawing the picture again makes it small and leaves its location data behind.
export async function shrink(file: File) {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  for (const quality of [0.85, 0.6]) {
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', quality))
    if (blob && blob.size <= 2 * 1024 * 1024) return blob
  }
  throw Error()
}
export async function upload(path: string, blob: Blob) {
  const r = await fetch(path, { method: 'POST', body: blob })
  if (!r.ok) throw Error()
  const picture = (await r.json()) as Picture
  keepPicture(path + '/' + picture.id, blob)
  return picture
}
// Each picture travels once. After that this page shows its own copy, so opening one is instant.
const copies = new Map<string, Promise<string>>()
function keepPicture(path: string, blob: Blob) {
  copies.set(path, Promise.resolve(URL.createObjectURL(blob)))
}
export function forgetPictures() {
  for (const copy of copies.values()) copy.then(URL.revokeObjectURL).catch(() => {})
  copies.clear()
}
function load(path: string) {
  let copy = copies.get(path)
  if (!copy) {
    copy = fetch(path).then(async (r) => {
      if (!r.ok) throw Error()
      return URL.createObjectURL(await r.blob())
    })
    copies.set(path, copy)
    copy.catch(() => copies.delete(path))
  }
  return copy
}
export function usePicture(path: string) {
  const [src, show] = useState(''),
    [failed, fail] = useState(false),
    [attempt, retry] = useState(0)
  useEffect(() => {
    let live = true
    fail(false)
    load(path).then(
      (url) => live && show(url),
      () => live && fail(true),
    )
    return () => {
      live = false
    }
  }, [path, attempt])
  return { src, failed, retry: () => retry(attempt + 1) }
}
