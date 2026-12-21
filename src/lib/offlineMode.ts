/**
 * 오프라인 모드 판별.
 * Pickle 미니앱은 외부 네트워크가 차단되고(스크립트·이미지·fetch 모두 자기 백엔드만 허용),
 * Capacitor APK 도 오프라인 우선이므로, 패키징 시 index.html 에
 * `<meta name="tlog-offline" content="1">` 를 넣어 표시한다.
 * GitHub Pages 웹 빌드에는 이 메타가 없어 온라인 타일·역지오코딩·장소 검색을 사용한다.
 */
export const OFFLINE_MODE =
  typeof document !== 'undefined' && !!document.querySelector('meta[name="tlog-offline"]');
