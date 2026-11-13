# AWS 단일 서버 실행 안내

이 폴더는 AWS에 배포할 실행 설정이다. 현재 공개 사이트와 별도로 Node.js 24 서버를 실행한다. 로컬 Node 검증과 별개로 Docker·실제 S3·EC2·HTTPS는 배포 환경에서 확인한다.

2026-11-13 사용자 전달 기준으로 유료 플랜·고급 기능 활성화, 서울 리전 접근, 조직 전체 월 30달러 예산과 10·20·30달러 알림, 가비아 `lunaandsleep.co.kr` 구매를 완료했다. `Idea Launchpad` 계정에 쇼핑몰을 배포하며 관리 계정에는 서버를 만들지 않는다. 서울 EC2에 Docker를 설치하고 고정 IP `13.209.177.152`, 기본 도메인 및 `www` DNS 연결을 확인했다. EC2의 `lunaandsleep-ec2-role`로 `lunaandsleep-prod-media`의 사진 저장/조회와 시험 DB 백업/복원을 검증했다. 현재 실제 도메인에서 HTTPS와 준비 모드 앱이 실행 중이다. 신규 주문·회원가입은 차단하며 실결제는 꺼져 있다. 최초 관리자 등록은 완료했고, 로그인 복구 후 새 비밀번호 변경과 최신 관리자 콘텐츠 이전은 남아 있다. 버킷 전체 공개 차단·기본 암호화·TLS 정책 설정의 콘솔 대조도 남아 있다. MFA와 개인 작업 계정은 사용자 요청으로 보류된 상태다. 예산은 알림용이며 사용료를 자동 차단하지 않는다.

## 구성과 파일

- `Dockerfile.aws`: 화면을 `public/`에 준비하고 서버 필수 패키지만 설치한다. 전체 개발 프레임워크는 운영 이미지에 설치하지 않는다.
- `compose.yaml`: 앱과 Caddy를 실행한다. DB와 인증서는 영구 볼륨으로 분리한다.
- `Caddyfile`: 회사 도메인 HTTPS와 앱 요청 전달.
- `.env.example`: 빈 환경 설정 양식. 복사한 `.env`는 Git과 Docker 이미지에 포함하지 않는다.
- `instance-role-policy.example.json`: S3 사진·백업에만 접근하는 EC2 역할 권한 예시.
- `lunaandsleep-prod-media-role-policy.json`: 현재 버킷 이름을 적용한 EC2 역할용 정책. 파일 생성만으로 AWS에 권한이 연결되지는 않는다.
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

## 최초 서울 배포 사양과 비용

2026-11-13 확인한 초기 제안이다. 실제 주문량·동시 접속·메모리 사용을 측정하기 전이므로 운영 성능을 보장하는 사양은 아니다. `Idea Launchpad` 계정과 서울 리전을 선택한 뒤 아래 값으로 서버 생성을 준비한다.

| 항목 | 초기 값 |
| --- | --- |
| 이름 | `luna-and-sleep-prod` |
| 운영체제 | Ubuntu Server 24.04 LTS, 64비트 x86 |
| 인스턴스 | `t3.small`, 2 vCPU / 2 GiB 메모리 |
| 구매 방식 | 온디맨드 |
| CPU 크레딧 | `standard`. 크레딧이 소진되면 기본 성능으로 제한된다. 부하 검사 후 조정한다. |
| 디스크 | 암호화된 gp3 20 GiB, 기본 3,000 IOPS / 125 MiB/s |
| 종료 시 디스크 삭제 | DB가 있는 디스크는 해제하고, 서버 삭제 후에도 별도 정리 전까지 저장 요금이 발생함을 확인한다. |
| 네트워크 | 인터넷 게이트웨이 경로가 있는 퍼블릭 서브넷, NAT Gateway 추가 없음 |
| 고정 주소 | Elastic IP 1개. 연결 후 공인 IPv4 주소를 중복 보유하지 않는다. |
| 공개 접근 | TCP 80·443. SSH 22는 담당자 현재 IP `/32`만 허용 |
| 메타데이터 | IMDSv2 필수, 응답 hop limit 2 |

Node 서버와 Caddy, SQLite, Docker 빌드를 함께 실행하므로 1 GiB보다 여유가 있는 2 GiB로 시작한다. Linux 컨테이너 빌드와 메모리 사용은 실제 서버에서 추가 확인한다. DB와 사진은 서로 다른 영구 저장소를 사용한다.

월 730시간 상시 실행, 사진 저장량 5 GiB 예시, 크레딧 차감 전 비용은 다음과 같다.

| 항목 | 공식 단가 | 월 예상 금액(USD) |
| --- | --- | --- |
| Linux `t3.small` | 0.026/시간 | 18.98 |
| gp3 20 GiB | 0.0912/GB·월 | 1.824 |
| 공인 IPv4 1개 | 0.005/시간 | 3.65 |
| S3 Standard 5 GiB | 0.025/GB·월 | 0.125 |
| 기본 합계 | | 약 24.58 |

부가세 10%를 단순 반영하면 약 27.04달러다. 실제 원화 청구는 크레딧 적용, 세금 계산, 환율에 따라 달라진다. S3 요청, 사진의 이전 버전과 DB 백업 누적량, EBS 스냅샷, 추가 모니터링, 무료 범위를 넘는 전송량은 위 합계에 포함하지 않았다. T3를 `unlimited`로 사용하면 추가 CPU 크레딧 비용도 발생할 수 있다. 조직 전체 월 30달러 예산은 초과를 차단하는 한도가 아니며 다른 계정 비용도 포함한다.

가격 근거: [서울 EC2·EBS 가격표](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/current/ap-northeast-2/index.csv), [서울 S3 가격표](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonS3/current/ap-northeast-2/index.json), [공인 IPv4 요금](https://aws.amazon.com/vpc/pricing/), [한국 부가세](https://aws.amazon.com/legal/awsk/), [T3 Standard 모드](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-performance-instances-standard-mode.html). 요금과 선택 가능한 사양은 실제 생성 시 다시 확인한다.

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
| `DOMAIN` | `lunaandsleep.co.kr`. 프로토콜·경로·포트·`www.` 접두사 없이 입력. Caddy가 `www.` 주소를 별도로 받아 기본 주소로 연결한다. |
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

가비아 DNS에서 아래 두 레코드를 준비한다. AWS로 도메인 등록기관을 이전할 필요는 없다. 기존에 같은 이름의 레코드가 있다면 용도를 확인하고 변경하며, 회사에서 사용하는 다른 DNS·메일 레코드는 유지한다.

| 호스트 | 유형 | 값 |
| --- | --- | --- |
| `@` | A | `13.209.177.152` (EC2 고정 공인 IP) |
| `www` | CNAME | `lunaandsleep.co.kr.` (가비아 입력 시 마지막 마침표 포함) |

IPv6를 준비하지 않았다면 두 이름에 잘못된 AAAA 레코드가 남아 있지 않은지도 확인한다. 기본 도메인과 `www` 모두 정상 조회되어야 각 주소의 HTTPS 인증서를 받을 수 있다. DNS 조회가 실패하면 등록기관의 네임서버와 DNS 영역 연결부터 확인한다.

```sh
cd /opt/luna-and-sleep/deploy/aws
docker compose build app
docker compose up -d
docker compose ps
docker compose logs --tail=50 app
```

Caddy가 도메인 검증을 통과하면 HTTPS 인증서를 발급한다. 80·443 접근과 DNS 연결이 필요하다. `https://www.lunaandsleep.co.kr/product?id=mink`는 경로와 검색 조건을 유지한 채 `https://lunaandsleep.co.kr/product?id=mink`로 308 리디렉션된다. 로그인·결제의 기준 주소는 `www` 없는 기본 주소다. 앱은 `127.0.0.1:3000`에도 연결되어 서버 내부 진단이 가능하며, 외부는 Caddy를 통해서만 접근한다. `TRUST_PROXY=true`는 이 구조를 전제로 한다. 앱을 별도로 외부 포트에 공개하지 않는다.

`/api/health`, 홈, 상품 상세, 관리자 로그인, 파일 업로드, HTML 상세 표시를 확인한다. `/api/health`는 DB 연결을 검사하며 S3 권한까지 확인하지 않는다. 사진을 실제로 올리고 다시 조회한 뒤 아래 백업 명령까지 성공해야 S3 연결을 검증한 것으로 본다. 최초 `/admin`의 관리자 설정 화면에서 `.env`의 초기 설정 토큰으로 계정을 만든다. 생성 후 토큰을 `.env`에서 지우고 앱을 재생성한다. 이전 도구에 사용할 양쪽 관리자 모두 초기 비밀번호 변경을 완료한다.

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

- 버킷 전체 공개 차단·기본 암호화·TLS 거부 정책의 콘솔/API 대조
- 현재 역할에는 `s3:ListBucket`이 없어 S3는 누락과 접근 거부를 모두 403으로 응답할 수 있다. 앱은 이를 캐시되지 않는 503 `MEDIA_UNAVAILABLE`로 구분 처리한다. 확인된 누락만 404이며 HEAD는 본문을 다운로드하지 않는다. 누락 자체를 정확히 구분해야 한다면 별도 권한/저장소 설계 검토가 필요하다.
- 관리자 콘텐츠 이전 후 컨테이너 재생성·EC2 재시작 뒤 실제 DB/사진 유지 검증
- HTTPS 자동 갱신 결과 확인. 최초 발급·두 도메인 접속·HTTP 전환은 확인 완료
- 원본 사이트 최신 관리자 자료를 대상으로 하는 이전 적용
- 메일·Google·카카오·네이버·PG 실제 계정 연동과 필요한 검수
- 실제 부하, 디스크 여유, 백업 실패 알림과 별도 서버 복구 리허설

현재 저장소의 자동 테스트는 로컬 실행과 S3 모형 응답으로 동작을 검증한다. 아래의 EC2 로컬 저장소 검사와 실제 S3 연동 검사는 구분해 기록한다.

2026-11-13 로컬 검증 기록: 전체 자동 테스트 73개, 기존 사이트 빌드, 원본 상품 자료 검사 통과. `npm run aws:verify-package`는 Dockerfile의 운영 파일 목록을 임시 폴더에 복사하고 운영 전용 의존성만 새로 설치해 서버·DB·관리자 생성·상품 이미지 접근을 확인한다. 이 격리 실행도 통과했다. EC2 생성 직전 AWS·콘텐츠 이전 테스트 32개와 운영 묶음 검증을 다시 통과했다.

2026-11-13 EC2 실행 검증 기록:

- SSH로 Ubuntu 24.04.5 LTS, x86_64, `t3.small` 2 vCPU / 약 2 GiB, 20 GiB 디스크, cloud-init 완료를 확인했다.
- 공식 Docker apt 저장소에서 Docker Engine 29.9.3, Compose 5.7.1을 설치하고 `hello-world` 실행을 확인했다.
- 소스 커밋 `027b1ebf07ea375a71146744e1e9f38e52e8588f`의 배포 파일을 전송하고 SHA-256 일치를 확인했다. 설치 위치는 `/opt/luna-and-sleep`이다.
- 실제 Linux에서 `Dockerfile.aws` 빌드를 통과했다. 이미지 태그는 `luna-and-sleep-aws:027b1eb` 및 `luna-and-sleep-aws:local`, 실행 Node 버전은 24.22.3이다.
- 공개 포트를 열지 않은 검사 컨테이너에서 홈·DB 상태·기본 상품 54개·상품 이미지·검사용 관리자 로그인·준비 모드 주문 차단을 확인했다.
- 컨테이너를 제거한 뒤 새로 실행해도 동일 검사 볼륨의 DB와 로컬 미디어 검사 파일이 유지되는 것을 확인했다. EC2 자체 재부팅 검증은 아직 하지 않았다. 실제 S3 사진 검증은 아래에 별도로 기록한다.
- Docker 브리지 네트워크에서 IMDSv2 토큰 발급과 인스턴스 식별 조회를 확인했다. 토큰 없는 메타데이터 요청은 401로 차단된다. 이후 S3용 `lunaandsleep-ec2-role` 프로파일 연결과 실제 컨테이너의 역할 사용을 확인했다.
- `luna-preflight-027b1eb`는 검사용 Docker 볼륨이며 운영 `luna-store-data`와 다르다. 이 검사용 데이터를 운영 데이터로 사용하지 않는다. 검사 컨테이너는 종료됐고 운영 상점은 아직 공개하지 않았다.
- EC2 생성 화면에서 선택한 EBS 암호화·종료 시 삭제 설정과 보안 그룹은 AWS 콘솔/API로 최종 대조해야 한다.

2026-11-13 19:41 KST 실제 S3 연결 검증 기록:

- 운영 앱과 같은 Docker 이미지에서 EC2 역할의 기본 자격 증명 경로를 사용했다. 별도 AWS 액세스 키는 생성하거나 설정하지 않았다.
- `lunaandsleep-prod-media`의 버전 관리 `Enabled`를 확인했다. 시험 PNG 68바이트를 실제 `createS3Bucket` 어댑터로 저장하고 HEAD의 크기·타입, GET의 SHA-256 일치, 저장 객체의 `AES256` 암호화 및 VersionId를 확인했다.
- 해당 시험 객체의 인증 없는 HTTPS 조회가 403으로 차단됐다. 이 결과만으로 버킷 전체 공개 차단 설정·기본 암호화 설정·HTTP 차단 정책을 검증한 것으로 취급하지 않는다.
- 개인정보 없는 시험 DB를 실제 `backupDatabase`로 `aws-backups/deployment-preflight/`에 백업했다. 특정 VersionId로 다운로드한 12,288바이트 DB의 SHA-256, SQLite 무결성과 시험 행 복원, manifest 일치를 확인했다. 운영 데이터·회원·주문을 복원한 결과는 아니다.
- 검사 파일은 `media/deployment-preflight/73944e0f-f2bd-460b-85b8-9211cc357835.png`, 백업 manifest는 `aws-backups/deployment-preflight/2026-11-13T10-41-30-863Z-aed66611-4563-45a0-8937-1d66a700f0b8/manifest.json`이다. 객체 삭제 권한은 없으며 검사용으로 구분해 남겼다.
- 없는 media 키의 HEAD/GET에서 실제로 403이 반환되는 것을 확인했다. 위 보완 항목에 기록했으며 운영 공개 전 처리 방식을 검증한다.
- 이 검사 당시 운영 앱·HTTPS는 실행 전이었다. 이후 실행 결과는 아래에 기록한다. 운영 백업 타이머는 아직 설치하지 않았다.

2026-11-13 19:45~19:50 KST 도메인 첫 실행 기록:

- 인증서 연락 이메일, 새 무작위 `AUTH_SECRET`과 초기 관리자 토큰을 서버 `.env`에만 설정했다. 파일 권한은 0600이며 실제 값은 Git·문서에 포함하지 않았다. 회사가 제공한 이메일은 인증서 연락 용도로만 사용했다.
- Caddy 2.11.9 설정 검증 후 실제 인증서를 발급했다. 일반 인증서 검증을 켠 외부 요청으로 기본 주소와 `www` HTTPS 연결을 확인했다. HTTP는 HTTPS로, `www`는 기본 주소로 308 전환하며 상품 경로와 쿼리를 유지한다.
- 운영 앱 소스는 `8c29b69909dce3d4af782d25b9ccb4fb31b6b199`이다. 이미지 저장소 오류 처리 수정 전 새 운영 DB를 S3에 백업하고, 수정 이미지를 빌드·재생성했다. DB는 운영 영구 볼륨에 유지한다.
- 홈·상품 HTML·관리자 HTML·상태 API가 200, 인증 없는 관리자 상품 조회가 401, 주문·가입 시도가 503 `STORE_PREPARING`임을 확인했다. 첫 관리자 등록 상태는 미완료다.
- 실제 S3 시험 이미지 `/api/media/301c075a-30d0-400c-be0e-19bbf1dd0d43.png`를 도메인에서 GET/HEAD로 조회하고 원본 SHA-256 일치를 확인했다. 잘못된 저장소 응답은 503/no-store로 반환한다.
- 앱 재시작을 수행했다. 관리자 상품·사진·HTML·배너의 실제 이전과 이전 후 재시작 검증은 별도 단계로 남는다.
- 초기 관리자 설정 키 전달 파일은 OneDrive 밖의 현재 Windows 사용자 전용 폴더에 저장했다. 비밀번호는 사용자가 HTTPS 관리자 화면에서 직접 정한다. 등록 확인 후 서버 초기 토큰을 제거하고 앱을 재생성해야 한다.

2026-11-13 첫 관리자 로그인 복구 기록:

- 사용자 요청으로 기존 관리자 계정의 로그인 복구를 진행했다. 기존 비밀번호 원문은 조회하지 않았다. 복구 전 운영 DB를 S3에 백업했다.
- 계정 1개·주문 0개인 준비 모드에서 해당 관리자의 비밀번호만 무작위 임시 값으로 교체하고 강제 변경 표시를 설정했다. 기존 세션을 종료하고 확인된 임시 로그인 제한 항목 2개만 해제했다. 사용자·상품·설정은 삭제하지 않았으며 상품 54개와 DB 무결성을 확인했다.
- 임시 비밀번호는 OneDrive 밖의 현재 Windows 사용자 전용 파일로만 전달했다. 코드·Git·채팅 출력에는 넣지 않았다. 실제 HTTPS 로그인과 비밀번호 변경 전 관리자 기능 차단을 검증한 뒤 검사 세션을 로그아웃했다.
- 최초 등록 완료를 확인해 서버의 ADMIN_BOOTSTRAP_TOKEN을 비우고 앱을 재생성했다. AUTH_SECRET은 유지했다.
- 별도로 발견한 비밀번호 앞뒤 공백 처리 불일치를 수정했다. 등록·로그인·현재 비밀번호 확인이 같은 원문을 비교한다. 사용자 입력 원문을 확인하지 않았으므로 이번 실패의 직접 원인이라고 단정하지 않는다.
- 인증 회귀 검사 28개 통과. 실제 서버 소스는 80a7ce8b8a3b425584527d7ee3dc95b02caf4977이며 재배포 후 임시 로그인도 통과했다. 사용자의 새 비밀번호 변경 완료 확인은 다음 단계다.
