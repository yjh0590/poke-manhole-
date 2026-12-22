# 포케루트

일본 도도부현 47곳의 포켓몬 맨홀 도감입니다. 지역을 고르거나 전국에서 검색하고, 직접 찍은 사진으로 도감을 채울 수 있습니다. 2026년 12월 22일 확인한 공식 목록의 496개 맨홀이 수록되어 있습니다.

## 실행

Node.js 22 이상에서 `npm start`를 실행한 뒤 [localhost:4173](http://localhost:4173)을 엽니다. 별도 설치와 API 키 없이 실행됩니다. `npm test`로 도감 데이터와 검색·수집 필터를 확인할 수 있습니다.

## 사진 기록

도감에서 맨홀을 고르거나 **사진 등록**에서 항목을 선택합니다. 모바일 브라우저에서는 후면 카메라로 촬영하거나 앨범에서 사진을 선택할 수 있습니다. 저장한 사진과 메모는 같은 주소의 같은 브라우저에서 다시 열 수 있습니다. 맨홀별로 현재 사진 한 장을 보관하며, 상세 화면에서 다운로드할 수 있습니다.

홈 화면 설치와 오프라인 이용은 지원 브라우저에서 HTTPS 또는 localhost로 최초 로딩이 완료된 뒤 사용할 수 있습니다. 전국 목록과 사진 기록은 오프라인에서도 열리며, 홋카이도 이외의 공식 이미지와 게임 도트 그림은 오프라인 기능이 준비된 뒤 온라인으로 본 것만 저장합니다. 지도 탭은 [MapLibre GL JS](https://maplibre.org/)와 [OpenFreeMap](https://openfreemap.org/) 타일을 쓰며 지명을 한국어 우선으로 표시합니다. 지도와 공식 상세 페이지는 인터넷 연결이 필요합니다. 브라우저의 사이트 데이터를 삭제하면 수집 기록도 삭제됩니다.

## 게임 도감 정보

타입, 키, 몸무게, 한국어 도감 설명, 도트 그림은 [PokeAPI](https://pokeapi.co/)에서 가져옵니다. `node scripts/build-dex.mjs`로 `public/dex-data.js`와 `public/dex-*.png`를 다시 만듭니다. 알로라·가라르·히스이 폼은 설명이 원종 기준이라 비워 둡니다. 포켓몬 이미지와 설명의 권리는 Nintendo · Creatures · GAME FREAK에 있습니다. 글꼴은 [Galmuri](https://github.com/quiple/galmuri)(SIL OFL 1.1)입니다.

## 위치와 한국어 표기

2026년 12월 22일 기준 496개 항목의 주소와 지도 핀은 [포켓몬 공식 포케후타 일본어 목록](https://local.pokemon.jp/manhole/)을 기준으로 삼고 [영어 목록](https://local.pokemon.jp/en/manhole/)과 [포케후타 지도](https://data.pokefuta.com/ko/)를 대조했습니다. 시설명은 확인 가능한 경우 해당 지자체와 운영 기관의 안내를 적용했습니다.

포켓몬 이름은 [포켓몬코리아 도감](https://www.pokemonkorea.co.kr/pokedex)의 한국어 표기를 사용합니다. 지명은 [일본우편 주소 읽기](https://www.post.japanpost.jp/service/search/zipcode/download/utf-zip.html)를 기준으로 옮겼습니다. 지도 검색과 현지 확인에 쓸 일본어 주소를 상세 화면에 함께 표시합니다.

공식 목록의 설치 안내와 공지를 대조해 관람 제한, 입장권, 설치 예정 등을 표시합니다. 예를 들어 [이부스키 샤미드 맨홀](https://ibusuki.or.jp/news/2026/07/17/29983.html)은 이전이 끝난 위치를 사용하고 [기조정 맨홀](https://service.kijo.jp/~yurara/)은 현재 임시 전시장 정보를 표시합니다.

앱 파일을 수정해 배포할 때는 `public/sw.js`의 캐시 버전도 올려 오프라인 사본을 함께 갱신합니다.
