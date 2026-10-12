// 홈 배너와 카테고리 배너, 문구와 상품 순서를 관리합니다.
window.LUNA_SITE = {
  "version": "content-26fw",
  "promotions": {
    "enabled": true,
    "couponAmountLabel": "0000",
    "productName": "시그니처 구스 차렵이불 2장세트",
    "productImage": "assets/fw26/goose/gallery-01.jpg",
    "productHref": "product.html?id=goose"
  },
  // 공통 로고 파일과 원본 픽셀 크기입니다.
  "brand": {
    "name": "루나앤슬립",
    "logo": {
      "src": "assets/logo-horizontal.jpg",
      "alt": "LUNA AND SLEEP",
      "width": 2327,
      "height": 405
    }
  },
  // 홈 상단 캐러셀입니다. 배너마다 이미지, 설명, 이동 주소를 가집니다.
  "hero": {
    "intervalMs": 6500,
    "slides": [
      {
        "id": "goose",
        "title": "침실에 내려앉은\n포근한 계절",
        "eyebrow": "26FW · GOOSE BEDDING",
        "description": "시그니처 구스 차렵이불 2장세트",
        "linkLabel": "구스 이불 세트 보기",
        "image": "assets/fw26/goose/gallery-03.jpg",
        "alt": "자주색 구스 이불과 차콜 침구로 꾸민 침실",
        "href": "product.html?id=goose",
        "layout": "photo",
        "tone": "warm",
        "imageWidth": 1000,
        "imageHeight": 1000
      },
      {
        "id": "dual",
        "title": "겹겹이 쌓이는\n부드러운 취향",
        "eyebrow": "26FW · DUAL TOUCH",
        "description": "듀얼터치 극세사 블랭킷 3종",
        "linkLabel": "듀얼터치 블랭킷 보기",
        "image": "assets/fw26/dual/gallery-02.jpg",
        "alt": "세 가지 패턴의 접힌 듀얼터치 담요와 주황색 조명",
        "href": "product.html?id=dual",
        "layout": "photo",
        "tone": "neutral",
        "imageWidth": 1000,
        "imageHeight": 1000
      },
      {
        "id": "sofa-winter",
        "title": "머무는 자리마다\n따뜻하게",
        "eyebrow": "26FW · LIVING",
        "description": "장모극세사 소파패드 1+1",
        "linkLabel": "소파패드 세트 보기",
        "image": "assets/fw26/sofa-winter/gallery-04.jpg",
        "alt": "흰 소파와 바닥에 함께 펼친 장모극세사 소파패드",
        "href": "product.html?id=sofa-winter",
        "layout": "photo",
        "tone": "light",
        "imageWidth": 1000,
        "imageHeight": 1000
      },
      {
        "id": "mink",
        "title": "소파 위에 더하는\n나만의 포근함",
        "eyebrow": "26FW · MINK BLANKET",
        "description": "양면 밍크극세사 블랭킷 3장세트",
        "linkLabel": "밍크 블랭킷 보기",
        "image": "assets/fw26/mink/gallery-05.jpg",
        "alt": "밝은 소파에 걸친 꽃무늬 양면 밍크극세사 담요",
        "href": "product.html?id=mink",
        "layout": "photo",
        "tone": "warm",
        "imageWidth": 1000,
        "imageHeight": 1000
      }
    ]
  },
  "productRail": {
    "intervalMs": 0
  },
  // 상품 목록의 종류에 따라 상단에 보여줄 배너와 제목입니다.
  "categoryHeroes": {
    "all": {
      "title": "전체상품",
      "eyebrow": "ALL COLLECTIONS",
      "description": "침실에서 거실까지, 일상의 편안함을 채우는 선택.",
      "image": "assets/brand-living.webp",
      "mobileImage": null,
      "alt": "햇살이 드는 편안한 거실",
      "position": "center 55%"
    },
    "sleep": {
      "title": "Sleep",
      "eyebrow": "A GOOD NIGHT",
      "description": "이불부터 베개까지, 하루의 끝을 포근하게.",
      "image": "assets/fw26/goose/banner-wide.jpg",
      "mobileImage": null,
      "alt": "시그니처 구스 차렵이불 2장세트",
      "position": "center",
      "fit": "contain"
    },
    "bedding": {
      "title": "이불·침구",
      "eyebrow": "FOR YOUR BEDROOM",
      "description": "차곡차곡 더하는 포근함, 매일의 잠자리를 위해.",
      "image": "assets/fw26/goose/banner-wide.jpg",
      "mobileImage": null,
      "alt": "시그니처 구스 차렵이불 2장세트",
      "position": "center",
      "fit": "contain"
    },
    "pillow": {
      "title": "베개",
      "eyebrow": "REST YOUR HEAD",
      "description": "편안한 밤을 위한 베개와 베개커버.",
      "image": "assets/fw26/pillow/banner-wide.jpg",
      "mobileImage": null,
      "alt": "취향대로 골라 베는 맞춤 베개 10종",
      "position": "center",
      "fit": "contain"
    },
    "pad": {
      "title": "침대패드",
      "eyebrow": "LAYER YOUR COMFORT",
      "description": "잠자리에 부드럽게 더하는 한 겹.",
      "image": "assets/catalog/cat-s07-02.webp",
      "mobileImage": null,
      "alt": "차곡차곡 쌓인 워싱 침대패드",
      "position": "center 55%"
    },
    "mattress": {
      "title": "매트리스",
      "eyebrow": "A PLACE TO REST",
      "description": "휴식이 시작되는 자리.",
      "image": "assets/mattress-air.webp",
      "mobileImage": null,
      "alt": "밝은 침실의 매트리스",
      "position": "center 55%"
    },
    "living": {
      "title": "Living",
      "eyebrow": "EVERYDAY LIVING",
      "description": "함께 머무는 공간에 편안함을 더하세요.",
      "image": "assets/brand-living.webp",
      "mobileImage": null,
      "alt": "포근한 소품과 소파가 놓인 거실",
      "position": "center 55%"
    },
    "sofa": {
      "title": "소파패드",
      "eyebrow": "A SOFTER LIVING ROOM",
      "description": "머무는 자리를 포근하게 감싸는 한 겹.",
      "image": "assets/fw26/sofa-winter/banner-wide.jpg",
      "mobileImage": null,
      "alt": "장모극세사 소파패드 1+1",
      "position": "center",
      "fit": "contain"
    },
    "blanket": {
      "title": "담요",
      "eyebrow": "WRAP YOUR EVERYDAY",
      "description": "가볍게 덮고, 오래 머무는 포근함.",
      "image": "assets/fw26/dual/banner-wide.jpg",
      "mobileImage": null,
      "alt": "프리미엄 듀얼터치 극세사 블랭킷 3종",
      "position": "center",
      "fit": "contain"
    },
    "rug": {
      "title": "카페트·매트",
      "eyebrow": "COMFORT UNDERFOOT",
      "description": "발끝부터 달라지는 우리 집의 온기.",
      "image": "assets/catalog/cat-s10-01.webp",
      "mobileImage": null,
      "alt": "소파 앞에 놓인 워싱 카페트",
      "position": "center 72%"
    },
    "lifestyle": {
      "title": "생활소품",
      "eyebrow": "LITTLE THINGS, EVERY DAY",
      "description": "일상에 자연스럽게 스며드는 작은 편안함.",
      "image": "assets/catalog/cat-s11-01.webp",
      "mobileImage": null,
      "alt": "쿠션을 더한 거실",
      "position": "center 55%"
    },
    "cooling": {
      "title": "여름 냉감",
      "eyebrow": "SUMMER COMFORT",
      "description": "산뜻한 여름의 쉼을 위한 냉감 컬렉션.",
      "image": "assets/cooling-detail.webp",
      "mobileImage": null,
      "alt": "푸른 냉감 침구",
      "position": "center 55%"
    },
    "winter": {
      "title": "겨울 극세사",
      "eyebrow": "WINTER TEXTURES",
      "description": "부드러운 감촉으로 채우는 포근한 계절.",
      "image": "assets/fw26/mink/banner-wide.jpg",
      "mobileImage": null,
      "alt": "양면 밍크극세사 블랭킷 3장세트",
      "position": "center",
      "fit": "contain"
    },
    "fw": {
      "title": "26FW",
      "eyebrow": "A WARMER SEASON",
      "description": "침실부터 거실까지, 새 계절의 포근함을 만나보세요.",
      "image": "assets/fw26/goose/banner-wide.jpg",
      "mobileImage": null,
      "alt": "시그니처 구스 차렵이불 2장세트",
      "position": "center",
      "fit": "contain"
    },
    "best": {
      "title": "BEST",
      "eyebrow": "SEASONAL PICKS",
      "description": "포근한 계절을 위한 추천 상품.",
      "image": "assets/fw26/dual/banner-wide.jpg",
      "mobileImage": null,
      "alt": "프리미엄 듀얼터치 극세사 블랭킷 3종",
      "position": "center",
      "note": "판매 순위가 아닌 시즌 추천 상품입니다.",
      "fit": "contain"
    },
    "homeshopping": {
      "title": "홈쇼핑",
      "eyebrow": "ON AIR COLLECTION",
      "description": "홈쇼핑으로 소개한 침구와 리빙 컬렉션.",
      "image": "assets/sofa-cotton.webp",
      "mobileImage": null,
      "alt": "거실 소파 위에 놓인 패드",
      "position": "center 55%",
      "note": "카탈로그의 홈쇼핑 판매 표기 상품을 모았습니다. 방송 일정과 판매 구성은 별도 안내 예정입니다."
    }
  },
  "categoryTiles": [
    {
      "key": "bedding",
      "title": "이불·침구",
      "eyebrow": "FOR YOUR BEDROOM",
      "description": "차곡차곡 더하는 포근함, 매일의 잠자리를 위해.",
      "image": "assets/fw26/goose/gallery-01.jpg",
      "mobileImage": null,
      "alt": "시그니처 구스 차렵이불 2장세트",
      "position": "center 55%",
      "href": "products.html?group=bedding"
    },
    {
      "key": "sofa",
      "title": "소파패드",
      "eyebrow": "A SOFTER LIVING ROOM",
      "description": "머무는 자리를 포근하게 감싸는 한 겹.",
      "image": "assets/fw26/sofa-winter/gallery-01.jpg",
      "mobileImage": null,
      "alt": "장모극세사 소파패드 1+1",
      "position": "center 62%",
      "href": "products.html?category=sofa"
    },
    {
      "key": "blanket",
      "title": "담요",
      "eyebrow": "WRAP YOUR EVERYDAY",
      "description": "가볍게 덮고, 오래 머무는 포근함.",
      "image": "assets/fw26/dual/gallery-01.jpg",
      "mobileImage": null,
      "alt": "프리미엄 듀얼터치 극세사 블랭킷 3종",
      "position": "center 55%",
      "href": "products.html?category=blanket"
    },
    {
      "key": "rug",
      "title": "카페트·매트",
      "eyebrow": "COMFORT UNDERFOOT",
      "description": "발끝부터 달라지는 우리 집의 온기.",
      "image": "assets/catalog/cat-s10-01.webp",
      "mobileImage": null,
      "alt": "소파 앞에 놓인 워싱 카페트",
      "position": "center 72%",
      "href": "products.html?category=rug"
    }
  ],
  // 상품 ID를 이 순서대로 홈 추천 목록에 표시합니다.
  "materialTiles": [
    {
      "id": "cotton",
      "title": "순면",
      "english": "COTTON",
      "image": "assets/catalog/cat-s07-04.webp",
      "alt": "고밀도 워싱 순면 패드",
      "href": "products.html?material=cotton"
    },
    {
      "id": "microfiber",
      "title": "극세사",
      "english": "MICROFIBER",
      "image": "assets/fw26/dual/texture-detail.jpg",
      "alt": "듀얼터치 담요의 부드러운 극세사 원단",
      "href": "products.html?material=microfiber"
    },
    {
      "id": "cooling",
      "title": "냉감",
      "english": "COOLING",
      "image": "assets/catalog/cat-s04-01.webp",
      "alt": "냉감 패드와 베개커버",
      "href": "products.html?material=cooling"
    }
  ],
  "bestProductIds": [
    "goose",
    "dual",
    "sofa-winter",
    "mink",
    "microfiber",
    "cat-s05-05",
    "cat-s09-03",
    "cat-s10-02"
  ],
  "colorPreviews": {}
};
