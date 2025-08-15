import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Counter, Trend } from 'k6/metrics';

// 메트릭 정의
var loginSuccessRate = new Rate('login_success');
var reservationSuccessRate = new Rate('reservation_success');
var retryCounter = new Counter('retry_attempts');

// 400명 테스트
export var options = {
  stages: [
    { duration: '1m', target: 400 }
  ],
  
  thresholds: {
    http_req_duration: ['p(95)<5000'],
    login_success: ['rate>0.95'],
    reservation_success: ['rate>0.15'], 
  },
};

// 설정
var LOGIN_URL = 'http://localhost:8080/auth/login';
var RESERVATION_URL = 'http://localhost:8080/api/v1/booking/reservation';
var MAX_RETRY_ATTEMPTS = 3;
var MEMBER_NO_START = 202507260003;
var COMMON_PASSWORD = 'testpassword';

// 새로운 기차 노선 정보
var TRAIN_SCHEDULE_ID = 527;

var STATIONS = [54, 53, 50, 49, 47, 44];

// 좌석 범위 (총 344개 좌석)
var SEAT_RANGES = [
  { min: 259199, max: 259414 }, // 56개 좌석
];

// 승객 수 조합 (1~3명)
var PASSENGER_COMBINATIONS = [
  [{ "passengerType": "ADULT", "count": 1 }],                                           // 1명
  [{ "passengerType": "ADULT", "count": 2 }],                                           // 2명
  [{ "passengerType": "ADULT", "count": 3 }],                                           // 3명
  [{ "passengerType": "ADULT", "count": 1 }, { "passengerType": "CHILD", "count": 1 }], // 성인1+아동1
  [{ "passengerType": "ADULT", "count": 2 }, { "passengerType": "CHILD", "count": 1 }], // 성인2+아동1
  [{ "passengerType": "ADULT", "count": 1 }, { "passengerType": "CHILD", "count": 2 }]  // 성인1+아동2
];

function loginUser(memberNo) {
  var response = http.post(LOGIN_URL, JSON.stringify({
    memberNo: memberNo,
    password: COMMON_PASSWORD
  }), {
    headers: { 'Content-Type': 'application/json' },
    timeout: '10s',
  });
  
  var success = check(response, {
    'login ok': function(r) { return r.status === 200; },
  });
  
  loginSuccessRate.add(success);
  
  if (success) {
    try {
      return JSON.parse(response.body).result.accessToken;
    } catch (e) {
      return null;
    }
  }
  return null;
}

function getRandomStationPair() {
  // 출발역과 도착역을 랜덤하게 선택 (출발 < 도착)
  var departureIndex = Math.floor(Math.random() * (STATIONS.length - 1));
  var arrivalIndex = departureIndex + 1 + Math.floor(Math.random() * (STATIONS.length - departureIndex - 1));
  
  return {
    departureStationId: STATIONS[departureIndex],
    arrivalStationId: STATIONS[arrivalIndex]
  };
}

function getTotalPassengerCount(passengers) {
  var total = 0;
  for (var i = 0; i < passengers.length; i++) {
    total += passengers[i].count;
  }
  return total;
}

function generateRandomSeats(passengerCount) {
  var seats = [];
  var maxAttempts = 50;
  var attempts = 0;
  
  // 연속 좌석 선호 (60% 확률)
  if (Math.random() < 0.6 && passengerCount > 1) {
    // 랜덤 범위 선택
    var rangeIndex = Math.floor(Math.random() * SEAT_RANGES.length);
    var range = SEAT_RANGES[rangeIndex];
    
    // 연속 좌석 생성
    var maxStartSeat = range.max - passengerCount + 1;
    if (maxStartSeat >= range.min) {
      var startSeat = Math.floor(Math.random() * (maxStartSeat - range.min + 1)) + range.min;
      for (var i = 0; i < passengerCount; i++) {
        seats.push(startSeat + i);
      }
      return seats;
    }
  }
  
  // 일반 랜덤 좌석 선택
  while (seats.length < passengerCount && attempts < maxAttempts) {
    // 랜덤 범위 선택
    var rangeIndex = Math.floor(Math.random() * SEAT_RANGES.length);
    var range = SEAT_RANGES[rangeIndex];
    
    var seatId = Math.floor(Math.random() * (range.max - range.min + 1)) + range.min;
    
    if (seats.indexOf(seatId) === -1) {
      seats.push(seatId);
    }
    attempts++;
  }
  
  return seats.sort(function(a, b) { return a - b; });
}

function makeReservation(token, requestData) {
  var response = http.post(RESERVATION_URL, JSON.stringify(requestData), {
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + token,
    },
    timeout: '10s',
  });
  
  return response;
}

export default function () {
  var userIndex = ((__VU - 1) % 400) + 1;
  var memberNo = (MEMBER_NO_START + (userIndex - 1)).toString();
  
  // 로그인
  var token = loginUser(memberNo);
  if (!token) {
    console.log('로그인실패: ' + memberNo);
    return;
  }
  
  // 랜덤 출발/도착역 선택
  var stations = getRandomStationPair();
  
  // 랜덤 승객 조합 선택
  var passengers = PASSENGER_COMBINATIONS[Math.floor(Math.random() * PASSENGER_COMBINATIONS.length)];
  var passengerCount = getTotalPassengerCount(passengers);
  
  var reservationSuccess = false;
  
  // 최대 3번 시도
  for (var attempt = 1; attempt <= MAX_RETRY_ATTEMPTS && !reservationSuccess; attempt++) {
    // 매번 새로운 좌석 선택
    var seatIds = generateRandomSeats(passengerCount);
    
    var requestData = {
      trainScheduleId: TRAIN_SCHEDULE_ID,
      departureStationId: stations.departureStationId,
      arrivalStationId: stations.arrivalStationId,
      tripType: "OW",
      passengers: passengers,
      seatIds: seatIds
    };
    
    console.log(memberNo + ' 시도' + attempt + ': ' + stations.departureStationId + '→' + stations.arrivalStationId + ' ' + passengerCount + '명 좌석[' + seatIds.join(',') + ']');
    
    var response = makeReservation(token, requestData);
    
    if (response.status === 200 || response.status === 201) {
      // 성공 - 재시도 중단
      reservationSuccess = true;
      reservationSuccessRate.add(1);
      console.log(memberNo + ' 예약성공! ' + stations.departureStationId + '→' + stations.arrivalStationId + ' 좌석[' + seatIds.join(',') + ']');
      
    } else if (response.status === 409) {
      // 좌석 충돌
      seatConflictRate.add(1);
      console.log(memberNo + ' 좌석충돌[' + seatIds.join(',') + ']');
      
      if (attempt < MAX_RETRY_ATTEMPTS) {
        retryCounter.add(1);
        sleep(0.5 + Math.random() * 0.5);
      }
      
    } else {
      // 기타 에러
      console.log(memberNo + ' 에러(' + response.status + ') 좌석[' + seatIds.join(',') + ']');
      if (attempt < MAX_RETRY_ATTEMPTS) {
        sleep(0.5);
      }
    }
  }
  
  if (!reservationSuccess) {
    console.log(memberNo + ' 모든시도실패 ' + stations.departureStationId + '→' + stations.arrivalStationId);
  }
  
  sleep(Math.random() * 1.5);
}