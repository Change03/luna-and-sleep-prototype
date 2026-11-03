# 상점 API 계약

모든 변경 요청은 동일 출처 `Origin`과 `X-Luna-Request: 1`, JSON `Content-Type: application/json`을 보낸다. 쿠키는 `credentials: same-origin`을 사용한다. 오류는 `{error:{code,message}}`. 서버 가격과 재고가 기준이며 결제는 `test`만 지원한다.

- `GET /api/storefront` → `{products,site,settings}`. 원래 상품 필드는 보존되며 `status: active|draft`, `price: number|null`, `variants:[{id,name,price:number|null,stock,active}]` 추가. 활성 상품만 공개한다. settings에는 `paymentMode:test`, `shippingFee`, `freeShippingThreshold`, `storeName`, `businessInfo`, `theme:{background,text,accent}`, `sectionOrder`가 있다.
- `GET /api/session` → `{user:null|{id,email,name,role}}`.
- `POST /api/auth/register` `{email,password,name,acceptTerms:true,acceptPrivacy:true}` → `{user}`. 비밀번호 10~128자.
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
- `POST /api/admin/bootstrap` `{setupToken,email,password,name}` → `{user}`. 서버 환경변수 `ADMIN_BOOTSTRAP_TOKEN` 일치 및 최초 1회만 가능. 자동 로그인.
- `POST /api/admin/seed` `{}` → `{ok:true,created}`. 제공된 54개 상품·사이트 기본 자료 등록. 재호출 시 관리자 수정값 보존.
- `GET /api/admin/dashboard` → `{productCount,orderCount,testRevenue,pendingShipmentCount}`.
- `GET /api/admin/products` → `{products:[...]}`. 공개와 동일한 상품 구조+draft 포함.
- `POST /api/admin/products` 상품 전체 `{id,name,category,description,image,gallery,detailImages,price,status,variants,...기존 상품 필드}` → `{product}`. id는 slug.
  분류 편집은 `materialTags:[cotton|microfiber|cooling]`, `seasons:[autumn|winter|spring|summer]`, `channels:[online|homeshopping]`, `collection:string`, `bestRank:null|1~999`로 보낸다. 생략한 필드는 기존 값을 보존한다.
- `PUT /api/admin/products/:id` 위 상품 객체 → `{product}`. `variants`는 전체 목록. 기존 주문 variant는 삭제하지 않고 active:false로 보관.
  기존 상품 수정 시 GET 결과의 `updatedAt`을 그대로 보내야 한다. 주문이나 다른 편집으로 재고가 바뀌면 409 `EDIT_CONFLICT`를 반환한다.
- `GET /api/admin/orders` → `{orders:[...]}`, 최근 200건.
- `PUT /api/admin/orders/:id` `{status:shipped|delivered|cancelled,carrier?,trackingNumber?}` → `{order}`. 상태 전이·재고 복구는 서버 검사.
- `GET /api/admin/content` → `{site,settings,revision}`.
- `PUT /api/admin/content` `{site,settings,revision}` → `{site,settings,revision}`. 동시 수정 시 409. site는 기존 LUNA_SITE 전체 객체, 배너·문구·이미지·순서만 안전 검증 후 저장. settings의 테마와 배송비·상호·사업자 표시 정보 변경 가능. paymentMode는 test 고정.
- `POST /api/admin/media` `multipart/form-data`의 `file` 필드 → `{url,width:null,height:null}`. JPEG/PNG/WebP 5MiB 이하만 허용. 변경 요청 헤더는 동일하며 Content-Type은 브라우저가 설정.
- `GET /api/media/:key` → 업로드 이미지.
- `GET /api/admin/audit` → `{entries:[{action,target,createdAt,actorId}]}` 최근 100건.
- `GET /api/admin/inquiries` → `{inquiries:[...]}`. `userName,userEmail` 포함.
- `PUT /api/admin/inquiries/:id` `{reply}` → `{inquiry}`.

기본 저장 데이터는 `server/catalog-seed.json`의 `{products,site}`이며 루트 담당자가 생성한다. 초기 상품은 가격 미정·재고 0, variant ID `${productId}-default`, 이름 기본 구성. API 파일은 `server/api.mjs`, 라우트는 이 모듈에 Request와 Cloudflare env를 전달한다.
