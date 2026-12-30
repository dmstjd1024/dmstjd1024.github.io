---
title:  "SFTP 업로드와 네트워크 생성의 TOCTOU 수정"
subtitle: "디렉토리 생성은 mkdir -p 에, 상태 선점은 조건부 UPDATE 에 맡기고, 검증 후 저장은 부모 행을 잠근 한 트랜잭션으로 묶었다"
description: "디렉토리 생성은 mkdir -p 에, 상태 선점은 조건부 UPDATE 에 맡기고, 검증 후 저장은 부모 행을 잠근 한 트랜잭션으로 묶었다"
categories:
  - Spring
tags:
  - 동시성 제어
  - 예외 처리

date: 2026-05-10
last_modified_at: 2026-12-30
thumbnail: "/assets/img/thumbnail/spring_thumbnail.webp"
card_thumbnail: "/assets/img/thumbnail/spring_card.webp"
---
## 문제: SFTP 업로드가 동시에 들어오면 터졌다

- 프로젝트: 웹 버튼 클릭 → Hyperledger Fabric·Besu 네트워크를 Kubernetes 클러스터에 배포하는 플랫폼
- 인프라 계층: JSch로 원격 서버에 SSH/SFTP 접속 → bash 스크립트 전송 후 실행

- 해당 업로드 코드의 원격 디렉토리 생성 방식

```java
for (String dir : dirs) {
    currentPath.append("/").append(dir);
    try {
        sftpChannel.stat(currentPath.toString());   // 있나?
    } catch (Exception statEx) {
        sftpChannel.mkdir(currentPath.toString());  // 없으니 만들자
    }
}
```

- 전형적인 TOCTOU(Time-of-check to time-of-use)
- `stat` 확인 시점과 `mkdir` 생성 시점 사이에 다른 스레드 진입 가능
- 두 스레드가 함께 "없다"를 확인하면, 늦게 도착한 `mkdir` 은 이미 있는 디렉토리라 예외를 던지고 업로드가 실패한다
- 원인은 이 코드 구조로 판단했다. 당시 예외는 결과에 남지 않았다 (이유는 다음 절)

<div class="diagram" role="img" aria-label="확인과 생성 사이의 틈에 다른 스레드가 끼어드는 구조">
{% include diagrams/toctou--race-window.svg %}
</div>

## 원인 조사를 방해한 두 번째 결함

- 더 곤란했던 점: 실패 원인 미확인

- `ScriptResult`에 `exception`은 담김
- `errors` 리스트는 비어 있음
- 로그로 올라오는 건 errors 쪽
- 결과: 실패한 결과 객체를 받아도 **왜 실패했는지가 어디에도 남지 않음**

- 원인: `@Setter`가 붙은 평범한 필드 → 예외를 설정해도 아무 부수 효과 없음

## 어떻게 고쳤나

### 1. 루프를 지우고 셸에 위임했다

- 첫 수정 — `mkdir` 도 `try` 로 감싸고, 실패하면 `stat` 으로 다시 확인해 디렉토리가 있으면 무시
- 이러면 동시 생성은 넘어가지만, 확인과 생성 사이의 틈은 그대로다
- 7분 뒤 두 번째 수정 — 덧댄 예외 처리를 포함해 루프 자체를 삭제
- 원격 디렉토리 생성을 `mkdir -p`에 위임

```java
// 원격 디렉토리 생성과 이미 존재하는 디렉토리 처리는 mkdir -p 에 위임한다.
// SFTP 의 stat/mkdir 루프는 동시 업로드 시 TOCTOU race 가 생길 수 있으므로 쓰지 않는다.
String remoteDir = remoteFilePath.substring(0, remoteFilePath.lastIndexOf('/'));
if (!remoteDir.isEmpty()) {
    createRemoteDirectory(session, remoteDir);
}
```

`createRemoteDirectory` 에서 빠뜨리기 쉬운 것은 **종료 코드 확인**이다. JSch 의 exec 채널은 원격 명령이 실패해도 예외를 던지지 않는다. 아래는 일반 예시로 새로 쓴 것이다.

```java
static void createRemoteDirectory(Session session, String dir) throws Exception {
    ChannelExec exec = (ChannelExec) session.openChannel("exec");
    ByteArrayOutputStream stderr = new ByteArrayOutputStream();
    exec.setErrStream(stderr);
    // 경로를 작은따옴표로 감싼다. 공백이나 셸 문자가 들어 있어도 경로 하나로 읽힌다
    exec.setCommand("mkdir -p -- '" + dir.replace("'", "'\\''") + "'");
    try {
        exec.connect(5_000);
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
        while (!exec.isClosed()) {   // 닫히기 전의 종료 코드는 -1 이다
            if (System.nanoTime() > deadline) throw new IOException("mkdir 시간 초과: " + dir);
            Thread.sleep(50);
        }
        if (exec.getExitStatus() != 0) {
            throw new IOException("mkdir 실패(종료 코드 " + exec.getExitStatus() + "): "
                    + stderr.toString(StandardCharsets.UTF_8).strip());
        }
    } finally {
        exec.disconnect();
    }
}
```

JSch 2.27.0 으로 로컬 테스트용 SSH 서버에 돌려 봤다.

| 한 일 | 결과 |
|---|---|
| 공백과 작은따옴표가 든 경로 | 그대로 만들어짐 |
| 같은 경로를 스레드 8개가 동시에 | 8개 모두 성공 |
| 파일 아래에 디렉토리를 만들려 함 | `mkdir 실패(종료 코드 1): ... Not a directory` |
| 같은 실패, 종료 코드를 보지 않음 | 예외 없이 끝남 |

- `mkdir -p`는 부모 디렉토리를 순서대로 만들며, 이미 존재하는 디렉토리는 성공으로 처리한다
- 전체 경로 생성이 단일 시스템 호출인 것은 아니다. 애플리케이션의 `stat → mkdir` 루프와 동시 생성 처리를 검증된 도구에 위임한 것이다
- 다른 작업이 경로를 삭제·교체하는 경쟁까지 막는 것은 아니다
- 업로드 메서드는 43줄에서 23줄로 줄었다

<div class="diagram" role="img" aria-label="직접 예외 처리를 겹치는 방식과 디렉토리 생성을 도구에 위임하는 방식의 대비">
{% include diagrams/toctou--class-vs-instance.svg %}
</div>

### 2. 예외 설정에 부수 효과를 심었다

- `@Setter` 제거 후 setter 직접 구현

```java
public void setException(Exception exception) {
    this.exception = exception;
    if (exception != null) {
        String msg = exception.getMessage();
        addError("[" + exception.getClass().getSimpleName() + "] "
            + (msg == null ? "(no message)" : msg));
    }
}
```

- 효과: 예외를 담는 모든 호출부가 자동으로 errors에도 흔적을 남김
- 방식: 호출부를 하나하나 수정하는 대신 진입점 하나를 차단
- 효과: "빈 errors로 실패 결과가 반환되는" 상태를 구조적으로 불가능화

### 3. 같은 클래스를 상위 계층에서도 막았다

- SFTP 사건 정리 후, 같은 모양의 결함이 상위 계층에도 존재함을 확인
- 재현: 네트워크 생성 버튼을 빠르게 두 번 클릭 → 비동기 작업 2회 진입
- 사용한 도구: 두 가지

**중복 진입 → 원자적 UPDATE**

- `INSTALLING` 상태 신설
- `CREATED → INSTALLING` 전환을 UPDATE 한 방으로 처리

아래 코드는 형태를 보여 주려고 다시 쓴 예시다. 패키지와 메서드 이름은 바꿨다.

```java
// 영향받은 행 수가 1이면 상태 선점 성공, 0이면 CREATED 조건을 만족하는 행이 없음을 의미한다.
@Modifying
@Transactional
@Query("""
    UPDATE Network n SET n.status = com.example.NetworkStatus.INSTALLING
     WHERE n.id = :id AND n.status = com.example.NetworkStatus.CREATED
    """)
int markInstalling(@Param("id") String id);
```

```java
// 호출부: 선점하지 못한 요청은 여기서 끝난다
if (networkRepository.markInstalling(id) == 0) {
    return;
}
install(id);   // 실패하거나 예외가 나면 상태를 ERROR 로 바꾼다. 이유는 아래에 있다
```

- DB가 UPDATE의 원자성을 보장 → 별도 락 불필요
- 선점한 상태는 풀어 줘야 한다. 설치 도중 서버가 재시작되면 `INSTALLING` 이 그대로 남아, 다음 선점과 아래의 생성 검사를 계속 막는다
  - 설치 실패 — 상태를 `ERROR` 로 바꾼다. `install` 이 예외를 던져도 바뀌게 한다
  - 서버 재시작 — 앱이 뜰 때 진행 중 상태로 남은 네트워크를 찾아 실제 상태를 조회한다. 같은 날 뒤이은 수정에서 넣었고, 클러스터가 정상이면 완료로 바꾼다. 정상이 아니면 그대로 두고 사람이 처리한다

**검증-저장 구간의 TOCTOU → 비관락**

```java
@Lock(LockModeType.PESSIMISTIC_WRITE)
@Query("SELECT a FROM Agency a WHERE a.id = :id AND a.delYn = false")
Optional<Agency> findByIdForUpdate(@Param("id") String id);
```

- 막아야 할 구간: "진행 중 네트워크 검증 → 새 레코드 저장" 사이의 타 요청 진입
- 새 네트워크는 아직 행이 없어 잠글 수 없다. 그래서 같은 기관의 생성 요청이 공통으로 가리키는 부모 행(Agency)을 잠근다
- 잠금은 트랜잭션이 끝날 때 풀린다. **잠금 → 검증 → 저장이 한 트랜잭션** 안에 있어야 한다

```java
// 설명용 예시
@Transactional
public Network create(String agencyId) {
    agencyRepository.findByIdForUpdate(agencyId).orElseThrow();   // 두 번째 요청은 여기서 기다린다

    if (networkRepository.existsByAgencyIdAndStatusIn(agencyId, List.of(CREATED, INSTALLING))) {
        throw new IllegalStateException("진행 중인 네트워크가 있다");
    }
    return networkRepository.save(new Network(UUID.randomUUID().toString(), agencyId));
}
```

두 예시를 H2 에서 스레드 두 개로 동시에 불러 봤다. `markInstalling` 은 한쪽만 1, 다른 쪽은 0을 받았고, `create` 는 한 건만 저장됐다. 운영 DB 와 같은 조건의 시험은 아니다.

## 세 가지 도구의 선택 기준

| 방식 | 쓸 때 | 비용 |
|---|---|---|
| 낙관적 재시도 | 충돌이 드물고 재시도가 안전(멱등)할 때 | 충돌이 잦으면 재시도 폭풍 |
| 검증된 도구·원자적 연산에 위임 | 디렉토리 생성은 `mkdir -p`, 상태 선점은 조건부 UPDATE로 맡길 때 | 도구마다 보장 범위가 다름 |
| 비관락 | 여러 문장을 하나의 임계 구역으로 묶어야 할 때 | 락 대기, 데드락 가능성 |

- 중첩 catch 를 덧댄 첫 수정: 사실상 낙관적 재시도 — 실패하면 다시 확인하는 방식
- 이 디렉토리 생성 경로에서는 `mkdir -p`로 이미 존재하는 경우의 처리를 위임할 수 있었다
- 결론: 직접 만든 재시도 루프를 늘리기 전에 기존 도구의 보장 범위를 확인한다

## 남는 교훈

**버그 하나를 고칠 때 "이 버그의 클래스가 뭔가"를 먼저 묻는 게 이득일 때가 있다.**

- SFTP 한 건만 보면 예외 처리를 덧댄 첫 수정으로 끝낼 수도 있었다
- 대신 던진 질문 — "check-then-act 패턴이 어디에 또 있나"
- 결과: 네트워크 생성 경로에서 동일 형태 발견

**예외 처리를 겹겹이 두르고 있다면, 그건 설계가 잘못됐다는 신호일 가능성이 높다.**

- catch 안의 catch = "여기서 뭔가 근본적으로 잘못되고 있다"는 냄새
- 첫 작성 시점의 인상: 방어 코드

**진단 가능성은 기능이다.**

- 실패 원인을 예외로 확인하지 못하게 만든 것: 빈 errors 리스트
- 실패 경로가 자기 원인을 남기지 않으면 그 위의 모든 수정은 추측
