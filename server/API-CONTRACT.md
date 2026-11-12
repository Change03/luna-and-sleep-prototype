# 상점 API 계약

## HTML 상세 편집

- `POST /api/admin/detail-html/preview` `{html,assets?:{relativePath:"/api/media/..."}}` → `{html,warnings,missingImages}`. HTML 500KB, 이미지 매핑 최대 100개. HTML5 파서의 허용 목록으로 정화한다.
- 상품 `detailHtml`은 저장 때 다시 검증하고 미연결 이미지가 있으면 거절한다. 빈 문자열은 기존 이미지 상세로 되돌린다.
- `GET /api/products/:id/detail` → 활성 상품 HTML 문서. CSP로 스크립트·폼·외부 자원을 차단한다. iframe에는 `sandbox="allow-same-origin"`만 허용한다.

## 토스페이먼츠 결제

- `GET /api/payments/config` → `{mode,provider,ready,message,clientKey?}`. 비밀키는 응답하지 않는다.
- `POST /api/payments/prepare` `{items,shipping,expectedTotal,idempotencyKey,acceptPayment:true}` → `{order,payment:{orderId,orderName,amount,customerKey,clientKey,mode,expiresAt}}`. 재고 예약과 주문 저장은 함께 처리한다. 결제사 orderId는 내부 주문 UUID와 다르다.
- `POST /api/payments/confirm` `{orderId,paymentKey,amount}` → `{order}`. 소유자·금액·결제 환경을 확인하고 서버에서 승인한다. 완료가 확인되지 않으면 성공으로 응답하지 않는다.
- `POST /api/orders/:id/reconcile` `{}` → `{order}`. 본인 주문의 결제사 상태를 조회한다.
- `POST /api/orders/:id/cancel` `{reason?}` → `{order}`. 내부 테스트면 모의 취소, 토스 주문이면 발송 전 전액 취소를 처리한다.
- `PUT /api/admin/orders/:id`에서 `{status:"cancelled",reason}`은 전액 환불 API를 사용한다. 배송 처리는 결제 완료·검토 없음 상태여야 한다.
- `POST /api/admin/orders/:id/reconcile` `{}` → `{order}`.
- `POST /api/admin/payments/reconcile` `{}` → `{processed,resolved,pending,results}`. 최대 세 건, 관리자 전용. 불확실한 결과는 보류하며 재고를 임의로 복원하지 않는다.
- `POST /api/payments/webhook` 토스 `PAYMENT_STATUS_CHANGED` 알림. 본문 상태를 적용하지 않고 서버 키로 결제사 원장을 조회해 금액·주문번호·상태를 검증한다.

토스 주문 상태는 `awaiting_payment|paid|payment_review|payment_failed|cancellation_pending|shipped|delivered|cancelled`. 내부 테스트는 `test_paid`. 주문 `payment`에는 `status,orderId,expiresAt,lastErrorCode,receiptUrl`이 포함된다. 발송된 주문은 배송 상태를 보존하며 `payment.status=review`로 결제 검토 여부를 따로 표시한다.

승인·취소는 주문별 고정 멱등키를 사용한다. 응답 유실·DB 저장 실패는 원장 조회로 복구한다. 승인 재시도는 일정 간격과 같은 멱등키를 사용한다. 세부 운영 절차는 `docs/실결제-운영-준비.md`를 참조한다.

## 이메일 인증과 간편 로그인

- `GET /api/auth/options` → `{emailVerification:{ready,message},providers:[{id,label,ready}]}`. 키가 없는 서비스는 비활성이다. 서버 비밀키를 응답하지 않는다.
- `POST /api/auth/email/check` `{email}` → `{available,message}`. 대소문자·앞뒤 공백을 정규화한다.
- `POST /api/auth/email/send` `{email}` → `{challengeId,expiresAt,resendAfter:60}`. 6자리 인증번호, 10분 만료, 발송한도. 원문 번호를 응답하지 않는다.
- `POST /api/auth/email/verify` `{email,challengeId,code}` → `{verificationToken,expiresAt}`. 최대 5회 검사하며 성공한 번호는 재사용할 수 없다. 증명 토큰도 10분·일회성이다.
- `POST /api/auth/social/:provider/start` `{next?}` → `{url}`과 HttpOnly 브라우저 쿠키. 공급자는 `google|kakao|naver`만 허용한다.
- `GET /api/auth/social/:provider/callback` → 기존 회원은 로그인 후 `/login.html?social=success&next=...`, 새 회원은 `/signup.html?social=1&next=...`. 실패는 허용 목록의 `authError`만 전달한다. 상태값은 브라우저·공급자에 묶여 있고 한 번만 소비된다.
- `GET /api/auth/social/pending` → `{pending:null|{email,name,provider,emailVerified,needsEmailVerification,next}}`.
- `POST /api/auth/social/complete` `{name,acceptTerms:true,acceptPrivacy:true,emailVerificationToken?}` → `{user}`. 최초 간편 가입은 별도 동의 후 생성하며, 필요한 이메일 증명과 회원·연결 레코드를 원자적으로 저장한다.
- `POST /api/auth/social/cancel` `{}` → `{ok:true}`. 임시 가입 상태와 쿠키를 정리한다.

기존 이메일과 충돌하면 `ACCOUNT_EXISTS` 또는 `EMAIL_IN_USE`로 막고 자동 연결하지 않는다. 기존 간편 계정은 공급자 고유 ID로 찾는다. 신규 가입에서 Google 검증 Gmail·카카오 검증 이메일만 자체 OTP를 생략하고, 네이버·Google 외부 이메일·미확인 이메일은 인증 증명을 요구한다. 설정·실제 외부 검증 절차는 `docs/회원인증-설정-안내.md`를 참조한다.

## 기존 상점·관리 API

모든 변경 요청은 동일 출처 `Origin`과 `X-Luna-Request: 1`, JSON `Content-Type: application/json`을 보낸다. 쿠키는 `credentials: same-origin`을 사용한다. 오류는 `{error:{code,message}}`. 서버 가격과 재고가 기준이다. 결제 모드는 환경변수 PAYMENT_MODE의 test / toss_test / live이며 라이브 키와 활성화 조건이 없으면 결제 준비를 거절한다. 웹훅은 요청 출처 검사의 예외지만 결제사 원장 재조회로 검증한다.

- `GET /api/storefront` → `{products,site,settings}`. 원래 상품 필드는 보존되며 `status: active|draft`, `price: number|null`, `variants:[{id,name,price:number|null,stock,active}]` 추가. 활성 상품만 공개한다. settings에는 `paymentMode:test|toss_test|live`, `shippingFee`, `freeShippingThreshold`, `storeName`, `businessInfo`, `theme:{background,text,accent}`, `sectionOrder`가 있다.
- `GET /api/session` → `{user:null|{id,email,name,role,mustChangePassword,authMethod}}`.
- `POST /api/auth/register` `{email,password,name,acceptTerms:true,acceptPrivacy:true,emailVerificationToken}` → `{user}`. 비밀번호 10~128자. 같은 이메일의 인증 토큰을 한 번 소비해야 가입할 수 있다.
- `POST /api/auth/login` `{email,password}` → `{user}`.
- `POST /api/auth/logout` `{}` → `{ok:true}`.
- `POST /api/auth/password` `{currentPassword,newPassword}` → `{ok:true}`. 모든 기존 세션 해제.
- `PATCH /api/account` `{name}` → `{user}`.
- `GET /api/inquiries` → `{inquiries:[{id,subject,message,status,reply,createdAt,updatedAt}]}`. 본인 문의만.
- `POST /api/inquiries` `{subject,message}` → `{inquiry}`.
- `GET /api/cart` → `{items:[{productId,variantId,quantity}]}`. 로그인 필수.
- `PUT /api/cart` `{items:[...]}` → `{items:[...]}`. 최대 30줄, 수량 1~99.
- `POST /api/orders` `{items:[{productId,variantId,quantity}],shipping:{name,phone,postcode,address,addressDetail,memo},idempotencyKey,acceptTest:true,expectedTotal}` → `{order}`. 회원 주문만 지원. 결제 상태 `test_paid`, 실제 출금 없음. 서버 계산 금액과 expectedTotal이 다르면 409 PRICE_CHANGED. 장바구니에서는 주문한 옵션의 수량만 차감한다. 무료배송 기준이 0이면 조건 없음(기본 배송비 적용).
- `GET /api/orders` → `{orders:[...]}`. 본인 주문만, 최근 100건.
- `GET /api/orders/:id` → `{order}`. 주문에는 `id,number,status,paymentMode,total,subtotal,shippingFee,items:[{productId,variantId,name,variantName,quantity,unitPrice,image}],shipping,tracking:{carrier,number},createdAt`가 있다.
- `POST /api/orders/:id/cancel` `{}` → `{order}`. `test_paid`만 취소, 재호출 시 중복 재고 복구 없음.

관리자 `/admin.html`에서 사용하는 모든 `/api/admin/*`는 `role=admin` 필수(bootstrap 제외).

- `GET /api/admin/status` → `{initialized:boolean}` 공개. 개인 정보 없음.
- `POST /api/admin/bootstrap` `{setupToken,email,password,name,forcePasswordChange?:true}` → `{user}`. 서버 환경변수 `ADMIN_BOOTSTRAP_TOKEN` 일치 및 최초 1회만 가능. 자동 로그인. 초기 비밀번호 변경이 필요하면 세션 조회·로그아웃·비밀번호 변경 외 자료 접근을 차단한다. 새 비밀번호는 10자 이상이며 현재 값과 달라야 한다.
- `POST /api/admin/seed` `{}` → `{ok:true,created}`. 제공된 54개 상품·사이트 기본 자료 등록. 재호출 시 관리자 수정값 보존.
- `GET /api/admin/dashboard` → `{productCount,orderCount,testRevenue,pendingShipmentCount}`.
- `GET /api/admin/products` → `{products:[...]}`. 공개와 동일한 상품 구조+draft 포함.
- `POST /api/admin/products` 상품 전체 `{id,name,category,description,image,gallery,detailImages,detailHtml?,price,status,variants,...기존 상품 필드}` → `{product}`. id는 slug.
  분류 편집은 `materialTags:[cotton|microfiber|cooling]`, `seasons:[autumn|winter|spring|summer]`, `channels:[online|homeshopping]`, `collection:string`, `bestRank:null|1~999`로 보낸다. 생략한 필드는 기존 값을 보존한다.
- `PUT /api/admin/products/:id` 위 상품 객체 → `{product}`. `variants`는 전체 목록. 기존 주문 variant는 삭제하지 않고 active:false로 보관.
  기존 상품 수정 시 GET 결과의 `updatedAt`을 그대로 보내야 한다. 주문이나 다른 편집으로 재고가 바뀌면 409 `EDIT_CONFLICT`를 반환한다.
- `GET /api/admin/orders` → `{orders:[...]}`, 최근 200건.
- `PUT /api/admin/orders/:id` `{status:shipped|delivered|cancelled,carrier?,trackingNumber?}` → `{order}`. 상태 전이·재고 복구는 서버 검사.
- `GET /api/admin/content` → `{site,settings,revision}`.
- `PUT /api/admin/content` `{site,settings,revision}` → `{site,settings,revision}`. 동시 수정 시 409. site는 기존 LUNA_SITE 전체 객체, 배너·문구·이미지·순서만 안전 검증 후 저장. settings의 테마와 배송비·상호·사업자 표시 정보 변경 가능. paymentMode는 관리자 입력으로 바꿀 수 없고 서버 환경변수로 관리한다. terms, privacyPolicy, refundPolicy는 각 20,000자 이하 일반 텍스트다.
- `POST /api/admin/media` `multipart/form-data`의 `file` 필드 → `{url,width:null,height:null}`. JPEG/PNG/WebP 5MiB 이하만 허용. 변경 요청 헤더는 동일하며 Content-Type은 브라우저가 설정.
- `GET /api/media/:key` → 업로드 이미지.
- `GET /api/admin/audit` → `{entries:[{action,target,createdAt,actorId}]}` 최근 100건.
- `GET /api/admin/inquiries` → `{inquiries:[...]}`. `userName,userEmail` 포함.
- `PUT /api/admin/inquiries/:id` `{reply}` → `{inquiry}`.

기본 저장 데이터는 `server/catalog-seed.json`의 `{products,site}`이며 루트 담당자가 생성한다. 초기 상품은 가격 미정·재고 0, variant ID `${productId}-default`, 이름 기본 구성. API 파일은 `server/api.mjs`, 라우트는 이 모듈에 Request와 Cloudflare env를 전달한다.


## 관리자 옵션 사진과 상세 HTML

- 상품 관리 API의 각 옵션은 image: string | null을 지원한다. null은 상품 대표사진을 상속하고, 생략 시 기존 값을 보존한다. 관리자만 상품·옵션 사진을 변경할 수 있다.
- 고객의 옵션 선택은 지정된 사진을 보여줄 뿐 저장이나 수정 권한을 주지 않는다. 장바구니·주문서는 선택 옵션 사진을 사용하며 주문 당시 사진은 주문 항목에 보관한다.
- 제공된 26FW 원본 HTML의 외부 이미지 URL은 assets/fw26/detail-manifest.json의 정확히 일치하는 보관 원본으로 연결한다. 다른 외부 이미지와 스크립트는 기존 제한을 유지한다.
- HTML 미리보기 후 **상품 저장**까지 마쳐야 실제 상세에 적용된다. 이전 HTML의 회사 연락처·입금계좌·반품 안내는 현재 운영 정보와 대조한다.
- GET /api/admin/content-export: 관리자 전용 콘텐츠 ZIP. 상품·옵션 사진·HTML·홈 설정과 참조 업로드 이미지를 포함하며 회원·주문·비밀키는 제외한다. 15분당 3회, 상품 1,000개·JSON 4MiB·업로드 300개/24MiB 한도.
