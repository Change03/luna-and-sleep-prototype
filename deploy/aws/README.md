# AWS 단일 서버 실행 안내

이 폴더는 계정·도메인 준비 후 사용할 배포 설정이다. AWS 자원은 아직 만들지 않았다. 현재 공개 사이트와 별도로 Node.js 24 서버를 실행한다. 로컬 Node 검증과 별개로 Docker·실제 S3·EC2·HTTPS는 AWS 준비 후 확인한다.

## 구성과 파일

- `Dockerfile.aws`: 화면을 `public/`에 준비하고 서버 필수 패키지만 설치한다. 전체 개발 프레임워크는 운영 이미지에 설치하지 않는다.
- `compose.yaml`: 앱과 Caddy를 실행한다. DB와 인증서는 영구 볼륨으로 분리한다.
- `Caddyfile`: 회사 도메인 HTTPS와 앱 요청 전달.
- `.env.example`: 빈 환경 설정 양식. 복사한 `.env`는 Git과 Docker 이미지에 포함하지 않는다.
- `instance-role-policy.example.json`: S3 사진·백업에만 접근하는 EC2 역할 권한 예시.
- `bucket-policy.example.json`: 암호화되지 않은 HTTP로 S3 접근을 거부하는 정책 예시.
- `luna-backup.service`, `luna-backup.timer`: 시간 단위 백업 실행 예시. 설치 전에는 작동하지 않는다.

AWS 이미지 업로드는 EC2 역할의 임시 자격 증명을 사용한다. 소스나 `.env`에 AWS 액세스 키를 넣는 절차는 사용하지 않는다. 이 구성은 EC2 기준이며 인스턴스 역할이 없는 다른 서버 상품에서는 자격 증명 전달을 따로 설계해야 한다.

## 계정 준비 후 만들 AWS 자원

1. 서울 리전 `ap-northeast-2`에 EC2 한 대를 준비한다. 64비트 Linux와 Docker Engine + Compose 플러그인이 필요하다. 서버 크기와 비용은 실제 부하를 측정해 결정한다.
2. OS와 Docker 데이터가 저장되는 EBS를 암호화한다. 인스턴스 종료 시 디스크가 삭제되는 설정은 운영 정책에 맞게 확인한다. 재시작·컨테이너 재생성과 서버/볼륨 삭제는 다르다.
3. 고정 공인 IP를 연결한다. 보안 그룹의 공개 포트는 80·443만 열고, SSH를 쓰면 담당자 IP만 허용한다. 앱 포트 3000과 DB 파일은 외부에 노출하지 않는다.
4. 같은 리전에 S3 버킷을 만들고 모든 퍼블릭 액세스 차단, 버전 관리, 기본 서버 측 암호화(SSE-S3)를 켠다. 이 버킷을 정적 웹사이트로 공개하지 않는다.
5. 정책 JSON의 `REPLACE_WITH_PRIVATE_BUCKET`을 실제 버킷 이름으로 바꿔 EC2용 역할에 연결한다. S3 버킷에는 TLS 거부 정책을 적용한다. 역할에 전체 S3 관리자 권한이나 객체 삭제 권한을 주지 않는다.
6. EC2에 역할을 연결하고 IMDSv2를 필수로 설정한다. Docker 브리지 네트워크에서 역할 자격 증명을 받도록 메타데이터 응답 hop limit를 2로 설정한다. 컨테이너에서의 접근을 실제 검증한다.

S3의 `media/`는 상품 사진이다. 자동 삭제 수명주기를 적용하지 않는다. `aws-backups/`는 DB 스냅샷이며 보관 기간은 회사와 정한 뒤 백업 폴더에만 적용한다. 버전 관리는 별도 백업·복구 계획을 대체하지 않는다.

관련 공식 문서: [EC2 메타데이터 옵션](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/configuring-instance-metadata-options.html), [Docker 설치](https://docs.docker.com/engine/install/), [Caddy HTTPS](https://caddyserver.com/docs/automatic-https).

## 서버에 코드와 설정 준비

예시 설치 위치는 `/opt/luna-and-sleep`이다. 배포 권한을 가진 사용자로 저장소의 검증된 커밋을 가져온다. Git 인증은 별도 로그인이나 읽기 전용 배포 키를 이용하고, 토큰이 들어간 주소를 명령 기록에 남기지 않는다.

```sh
cd /opt/luna-and-sleep/deploy/aws
cp .env.example .env
chmod 600 .env
```

`.env`를 서버의 편집기로 설정한다.

| 설정 | 값 |
| --- | --- |
| `DOMAIN` | `shop.example.com`처럼 프로토콜·경로·포트 없는 실제 도메인 |
| `TLS_EMAIL` | 회사가 확인할 수 있는 인증서 연락 이메일 |
| `AWS_REGION` | `ap-northeast-2` |
| `S3_BUCKET` | 위에서 만든 비공개 버킷 이름 |
| `AUTH_SECRET` | 새 상점은 충분히 긴 무작위 값. 기존 회원 DB를 옮길 때는 기존 값 유지 필요 |
| `ADMIN_BOOTSTRAP_TOKEN` | 최초 관리자 생성용 무작위 값. 최초 생성 후 제거 |
| `APP_MAINTENANCE` | 이전 완료 전에는 `true` |
| `PAYMENT_MODE` | 최초 `toss_test`. 키 미등록 상태에서는 결제 불가 |
| `LIVE_PAYMENTS_ENABLED` | 최초 `false` |
| `SOURCE_REVISION` | 배포한 Git 전체 커밋 식별자. 선택 사항 |

무작위 값은 비밀번호 관리 도구로 생성하고 보관한다. 실제 비밀값은 이 문서·Git·공유 채팅에 기록하지 않는다. 운영 `.env`는 서버 관리 권한이 있는 사람만 읽을 수 있도록 관리한다.

환경 파일의 `AUTH_SECRET` 등은 프로세스 환경으로 전달된다. Docker 관리자 권한이 있는 사용자는 이를 조회할 수 있으므로 Docker 접근 자체를 제한한다. 회사의 비밀값 관리 정책이 정해지면 Secrets Manager 등으로 이 전달 경로를 바꿀 수 있다.

구글·카카오·네이버·메일·PG 설정은 `.env.example`의 빈 항목을 준비된 서비스부터 채운다. 구글 계정으로 AWS에 가입한 것과 Google 로그인 앱 설정은 별개다.

## 도메인 연결과 첫 실행

가비아 DNS에서 `DOMAIN`의 A 레코드를 EC2 고정 IP로 연결한다. AWS로 도메인 등록기관을 이전할 필요는 없다. IPv6를 준비하지 않았다면 잘못된 AAAA 레코드가 남아 있지 않은지도 확인한다. 회사에서 이미 사용하는 다른 DNS·메일 레코드는 유지한다.

```sh
cd /opt/luna-and-sleep/deploy/aws
docker compose build app
docker compose up -d
docker compose ps
docker compose logs --tail=50 app
```

Caddy가 도메인 검증을 통과하면 HTTPS 인증서를 발급한다. 80·443 접근과 DNS 연결이 필요하다. 앱은 `127.0.0.1:3000`에도 연결되어 서버 내부 진단이 가능하며, 외부는 Caddy를 통해서만 접근한다. `TRUST_PROXY=true`는 이 구조를 전제로 한다. 앱을 별도로 외부 포트에 공개하지 않는다.

`/api/health`, 홈, 상품 상세, 관리자 로그인, 파일 업로드, HTML 상세 표시를 확인한다. 최초 `/admin`의 관리자 설정 화면에서 `.env`의 초기 설정 토큰으로 계정을 만든다. 생성 후 토큰을 `.env`에서 지우고 앱을 재생성한다. 이전 도구에 사용할 양쪽 관리자 모두 초기 비밀번호 변경을 완료한다.

## 현재 사이트의 관리자 콘텐츠 이전

별도 개발 PC에서 같은 소스의 `tools/migrate-content.mjs`를 실행한다. 원본은 현재 `chatgpt.site`, 대상은 AWS의 HTTPS 주소다. 대상이 운영 주문을 받기 전에 진행한다. 필요한 환경 변수와 단계는 [AWS 이전 안내](../../docs/AWS-이전-안내.md)에 있다.

```text
node tools/migrate-content.mjs
node tools/migrate-content.mjs --apply
```

처음에는 점검만 한다. 실제 적용 전 원본 관리자 편집과 주문 처리를 잠시 멈춘다. AWS는 `APP_MAINTENANCE=true`를 유지한다. 상품·옵션·HTML·배너·테마와 사진을 확인하고 준비 모드가 신규 주문을 막는지 확인한다. 누락된 원본 이미지나 한도 초과가 있으면 우회하여 성공 처리하지 않는다.

현재 도구는 회원·주문·세션·메일 인증번호를 옮기지 않는다. 이전 대상에 보존해야 할 회원이나 주문이 있으면 이 단계에서 멈추고 별도 DB 이전 절차를 세운다. DB를 옮기는 경우 비밀번호 해시 검증에 사용한 기존 `AUTH_SECRET`도 안전하게 유지해야 한다.

회사 정보·가격·재고·약관과 결제/환불 테스트, 메일·소셜 로그인을 확인한 뒤 `APP_MAINTENANCE=false`로 바꾸고 앱을 재생성한다. 준비 모드 해제만으로 실결제가 켜지지는 않는다. 실결제는 PG 계약·심사·라이브 키·운영 검증 후 `PAYMENT_MODE=live`와 명시적 활성화 설정을 적용한다.

## 백업 실행과 설치

```sh
cd /opt/luna-and-sleep/deploy/aws
docker compose exec -T app node tools/aws-backup.mjs
```

백업 도구는 S3 버전 관리가 켜진 것을 확인한 뒤 실행 중인 SQLite의 일관된 복사본을 만든다. S3에 올린 DB를 다시 읽어 파일 크기와 SHA-256을 검증한다. 검증에 성공한 백업만 같은 폴더에 `manifest.json`을 만든다. DB 파일만 있고 manifest가 없다면 완료된 백업으로 취급하지 않는다.

운영 DB에는 회원·주문·배송지와 비밀번호 해시가 들어 있다. 서버 환경변수의 PG/API 키는 백업하지 않지만 DB 자체도 민감 자료이므로 비공개 저장소 권한을 유지한다. S3 사진은 DB 안에 포함되지 않고 `media/` 객체와 버전으로 보관된다. 백업 도구는 S3 사진 전체를 별도 복사하지 않는다.

일회성 백업과 복구 리허설을 통과한 뒤 아래 타이머를 설치한다. 설치 경로가 다르면 서비스 파일의 `WorkingDirectory`를 바꾼다.

```sh
sudo install -m 644 luna-backup.service /etc/systemd/system/luna-backup.service
sudo install -m 644 luna-backup.timer /etc/systemd/system/luna-backup.timer
sudo systemctl daemon-reload
sudo systemctl enable --now luna-backup.timer
systemctl list-timers luna-backup.timer
sudo journalctl -u luna-backup.service -n 30 --no-pager
```

시간 단위 실행이며 서버가 꺼져 있거나 백업 중 오류가 나면 백업은 생성되지 않는다. 운영 전 타이머 실패와 백업 지연을 감지할 알림을 별도로 설정한다. 데이터 손실 허용 시간에 맞춰 주기를 조정하고 EBS 스냅샷도 별도로 검토한다.

## 복구 리허설과 재배포

1. 고객 주문을 받지 않는 별도 복구 서버를 만든다. 실제 운영 DB를 바로 덮어쓰지 않는다.
2. S3의 완료된 `manifest.json`과 그 안의 DB `key`, `versionId`를 이용해 해당 버전 파일을 다운로드한다. 복구 작업자는 필요한 읽기 권한을 받아야 한다. 앱 역할은 백업 검증용 DB 버전 읽기를 허용하지만 사진의 과거 버전 조회·객체 삭제는 허용하지 않는다.
3. 로컬 파일 크기·SHA-256이 manifest와 같은지 확인한다. SQLite `quick_check`와 외래키 검사도 확인한다.
4. 앱을 멈춘 상태에서 새 영구 볼륨에 DB를 넣고 소유자를 컨테이너 node 사용자(UID 1000)에 맞춘다. 기존 WAL/SHM을 다른 시점의 DB와 섞지 않는다.
5. 해당 백업의 소스 버전과 기존 `AUTH_SECRET`, 동일 S3 사진 저장소를 연결한다. 준비 모드로 시작해 관리자 로그인·상품·사진·HTML·주문 읽기를 검증한다. 결제·메일 외부 발송은 끈다.
6. 승인된 주문이 있는 운영 환경은 결제사 상태와 대조한다. 검증 후 전환을 결정한다. 과거 DB 복원으로 실제 결제 내역을 지우는 방식의 롤백은 사용하지 않는다.

일반 코드 재배포는 사전 백업 후 아래와 같이 수행한다.

```sh
cd /opt/luna-and-sleep/deploy/aws
docker compose exec -T app node tools/aws-backup.mjs
docker compose build app
docker compose up -d --no-deps app
docker compose ps
```

`docker compose down -v`는 사용하지 않는다. 영구 DB와 인증서 볼륨을 삭제하는 옵션이다. 스키마가 바뀐 뒤에는 이전 코드 버전으로 무조건 되돌리지 말고 호환성을 먼저 확인한다. SQLite를 여러 앱 복제본이나 공유 네트워크 디스크에 연결하지 않는다.

## 아직 확인해야 하는 항목

- 실제 EC2 역할과 S3 업로드·조회·백업 권한
- Docker 이미지 빌드·앱 재시작 뒤 DB/사진 유지
- 가비아 DNS와 HTTPS 발급·갱신
- 원본 사이트 최신 관리자 자료를 대상으로 하는 이전 적용
- 메일·Google·카카오·네이버·PG 실제 계정 연동과 필요한 검수
- 실제 부하, 디스크 여유, 백업 실패 알림과 별도 서버 복구 리허설

현재 저장소의 자동 테스트는 로컬 실행과 S3 모형 응답으로 동작을 검증한다. AWS 계정에서 실행한 결과를 대신하지 않는다.

2026-11-13 검증 기록: 전체 자동 테스트 73개, 기존 사이트 빌드, 원본 상품 자료 검사 통과. `npm run aws:verify-package`는 Dockerfile의 운영 파일 목록을 임시 폴더에 복사하고 운영 전용 의존성만 새로 설치해 서버·DB·관리자 생성·상품 이미지 접근을 확인한다. 이 격리 실행도 통과했다. Docker 데몬과 실제 Linux 컨테이너, EC2/S3 서비스 연결은 계정 준비 후 별도 확인한다.
