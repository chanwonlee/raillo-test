import http from 'k6/http';

const API_URL = 'http://localhost:8080/api/v1/trains/search?page=0&size=10';

const REQUEST_BODY = {
  "departureStationId": 6,
  "arrivalStationId": 2,  
  "operationDate": "2025-08-01",
  "departureHour": 9,
  "passengerCount": 2
};

export const options = {
  stages: [
    { duration: '5m', target: 400 }
  ]
};

export default function () {
  const response = http.get(API_URL, {
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    },
  });
}