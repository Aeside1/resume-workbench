import { useEffect, useState } from 'react'

/** 监听浏览器媒体查询匹配状态，供壳层与内容区响应分界复用。 */
export function useMediaQuery(query: string): boolean {
  const read = () => (typeof window === 'undefined' ? false : window.matchMedia(query).matches)
  const [matches, setMatches] = useState(read)

  useEffect(() => {
    const list = window.matchMedia(query)
    const sync = () => setMatches(list.matches)
    sync()
    list.addEventListener('change', sync)
    return () => list.removeEventListener('change', sync)
  }, [query])

  return matches
}
