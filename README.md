## docker-compose
- raillo-backend-1, raillo-backend-2: Spring Boot
- raillo-nginx: 로드밸런서
- raillo-redis: 캐시 서버
- raillo-prometheus: 메트릭 수집
- rallo-grafana: 모니터링 대시보드

## prometheus.yml
- 애플리케이션 성능: HTTP 요청 수, 응답 시간, 에러율
- JVM 상태: 힙 메모리, GC 성능, 스레드 상태
- 데이터베이스: 연결 풀, 쿼리 성능, 락 상태
- 시스템 리소스: CPU, 메모리, 디스크 사용량

## nginx.config
- 로드 밸런서 + 리버스 프록시 역할
- least_conn: 가장 적은 활성 연결을 가진 서버로 요청 라우팅
  - 서버 풀: 두 개의 백엔드 인스턴스
  - raillo-backend-1:8080 ← Docker 컨테이너명
  - raillo-backend-2:8080 ← Docker 컨테이너명

## create-member.js
- 400명의 회원 가입을 편리하게 도와주는 테스트
```js
export default function () {
  const idx = __VU; // 1~400
  const name = `test${idx}`;
  const email = `test${idx}@test.com`;
```
- name: test1 ~ test400, email: test1@test.com ~ test400@test.com
- memberNo는 실제 DB에 저장된 값을 확인해야함

## raillo-stress-api-test.js
- 특정 API에 스트레스 테스트
### url 설정 
```js
const API_URL = 'http://localhost:8080/api/v1/trains/search?page=0&size=10';
```

### VU 설정
```js
export const options = {
  stages: [
    { duration: '5m', target: 400 }
  ]
};
```
- 5분간 점차적으로 400명씩 증가하면서 부하 테스트 진행

### Get 테스트 방법
1. Get요청으로 설정
```js
export default function () {
  const response = http.get(API_URL, {
    headers: {
      'Accept': 'application/json',
    },
  });
}
```

### Post 테스트 방법
1. 해당 api에 적절한 json 데이터를 REQUEST_BODY에 작성
```js
const REQUEST_BODY = {
  "departureStationId": 6,
  "arrivalStationId": 2,  
  "operationDate": "2025-08-01",
  "departureHour": 9,
  "passengerCount": 2
};
```
2. Post요청으로 설정
```js
export default function () {
  const response = http.post(API_URL, JSON.stringify(REQUEST_BODY), {
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    },
  });
}
```

## raillo-stress-test-script.js
- 예약 충돌 시나리오 테스트
### 준비사항
1. 회원 번호 세팅
- create-member.js로 DB에 저장된 400명의 member의 member_no중 가장 작은 수를 입력 (202507260001 ~ 202507260400)
```js
var MEMBER_NO_START = 202507260001;
```

2. 스케줄의 역 정보 
- 해당 527번 스케줄은 54 -> 53 -> 50 -> 49 -> 47 -> 44 순서대로 진행
```js
var TRAIN_SCHEDULE_ID = 527;

var STATIONS = [54, 53, 50, 49, 47, 44];
```

3. 스케줄에 해당하는 열차의 좌석 정보
- 400개 미만의 좌석을 준비
```js
// 좌석 범위 (총 344개 좌석)
var SEAT_RANGES = [
  { min: 259199, max: 259414 }, // 56개 좌석
];
```

### 충돌 여부 확인 방법
```sql
SELECT 
    COUNT(DISTINCT sr1.seat_id) as conflicted_seats
FROM seat_reservation sr1
    JOIN reservation res1 ON sr1.reservation_id = res1.reservation_id
    JOIN schedule_stop dep1 ON res1.departure_stop_id = dep1.schedule_stop_id
    JOIN schedule_stop arr1 ON res1.arrival_stop_id = arr1.schedule_stop_id
    JOIN seat_reservation sr2 ON sr1.seat_id = sr2.seat_id 
        AND sr1.reservation_id != sr2.reservation_id
    JOIN reservation res2 ON sr2.reservation_id = res2.reservation_id
    JOIN schedule_stop dep2 ON res2.departure_stop_id = dep2.schedule_stop_id
    JOIN schedule_stop arr2 ON res2.arrival_stop_id = arr2.schedule_stop_id
WHERE sr1.train_schedule_id = 527 -- 테스트에서 진행한 schedule_id 입력
    AND sr2.train_schedule_id = 527
    AND sr1.seat_id IS NOT NULL
    AND res1.reservation_status IN ('RESERVED', 'PURCHASED')
    AND res2.reservation_status IN ('RESERVED', 'PURCHASED')
    AND dep1.stop_order < arr2.stop_order
    AND arr1.stop_order > dep2.stop_order
    AND dep1.stop_order != arr2.stop_order
    AND dep2.stop_order != arr1.stop_order;
```

## 테스트 실행 방법
1. raillo-backend에서 Dockfile을 이용해  raillo-backend:v1.0 이름으로 이미지 빌드
```zsh
 docker build -t raillo-backend:v1.0 . 
```
2. 해당 폴더(raillo-test)에서 docker-compose build
```zsh
docker-compose up -d
```
3. k6 테스트 실행
```zsh
k6 run --out web-dashboard raillo-stress-api-test.js
```
- --out web-dashboard: http://localhost:5665 로 테스트 결과를 바로바로 Dashboard를 통해 확인이 가능
- 🚨 해당 페이지를 닫지 않으면 k6 테스트도 종료되지 않음