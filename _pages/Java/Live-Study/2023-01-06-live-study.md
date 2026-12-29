---
title:  "자바 라이브 스터디 1편 · JVM, 자바 코드 실행 과정"
subtitle: "백기선 Live Study 1주차"
description: "백기선 Live Study 1주차"
categories:
  - Java
tags:
  - JVM

date: 2023-01-06
thumbnail: "/assets/img/thumbnail/java_thumbnail.png"
redirect_from:
  - /java/live-study/
published: false
---
## 목적

---


자바 소스 파일(.java)을 JVM으로 실행하는 과정 이해하기


남궁성님이 출판하신 JAVA의 정석를 기반으로 작성하려고 한다.



## 학습할 것




### JVM이란 무엇인가

JVM이란 java를 실행하기 위한 가상 머신이다. 여기서 '가상머신' 대신 '가상 컴퓨터'라고 부르는게 이해하기 좋다.

자바로 작성된 애플리케이션은 모두 이 가상 컴퓨터에서 실행되기 때문에 Java Application이 실행되기 위해선 반드시 JVM이 필요하다.

일반 Application의 코드는 OS만 거쳐 하드웨어로 전달되는데 Java Application은 JVM을 한 번 더 거치며 실행 될 때 하드웨어에 맞게 컴파일을 진행한다.

그렇다고 JVM 하나로 통합되는게 아니라 각 OS에 맞는 JVM이 실행된다 (ex : Window용 JVM, Macintosh용 JVM, Linux용 JVM )

이래서 자바는 Write once, run anywhere (한번 작성시 어디서든 실행된다.) 라는 장점이 있다.

<div class="diagram" role="img" aria-label="일반 애플리케이션과 자바 애플리케이션의 실행 경로 비교">
{% include diagrams/live-study--jvm-portability.svg %}
</div>

### 컴파일 하는 방법

---
개발 툴을 이용해 .java 파일을 생성하고 build시 java Compiler의 javac라는 명령어를 사용해 .class 파일을 생성합니다. (이 .class는 파일은 아직은 어셈블리어가 아닌 자바 바이트 코드 입니다)
클래스 로더가 클래스 파일을 JVM에 로드하면 실행 엔진이 바이트코드를 해석하거나 JIT 컴파일해 실행합니다. 메서드 호출마다 JVM 스택에 프레임이 만들어져 지역변수와 피연산자 스택 등을 보관하고, 호출이 끝나면 프레임이 제거됩니다. Heap의 객체 메모리는 가비지 컬렉터가 별도로 관리합니다.

<div class="diagram" role="img" aria-label="자바 소스가 컴파일되어 실행되기까지의 단계">
{% include diagrams/live-study--compile-flow.svg %}
</div>


### 바이트코드란 무엇인가

자바의 바이트 코드란 JVM이 이해할 수 있는 언어로 변환된 자바 소스 코드이며, 자바 컴파일러에 의해 변환되는 각 명령의 연산 코드(opcode)가 1바이트다. 피연산자까지 포함한 명령 전체가 항상 1바이트인 것은 아니다.

바이트 코드의 확장자는 .class이며 가상머신만 설치되어 있다면, 어떤 운영체제에서라도 실행될 수 있습니다.



### JIT 컴파일러란 무엇이며 어떻게 동작하는지

일단 JIT(Just In Time) 컴파일러란 동적 번역 이라 할 수 있으며 실제로 프로그램을 실행하는 기점에서 기계어로 번역하는 컴파일러이다.

여기서 원래 컴퓨터 프로그램을 만드는 방법은 2가지가 있는데 인터프리트 방식과 컴파일 방식으로 나눌 수 있다.

Interpreter는 실행 중 프로그래밍 언어를 읽어가면서 해당 기능에 대응하는 기계어 코드를 실행한다.

반명 정적 compile은 실행하기 전에 프로그램 코드를 기계어로 번역한다.

일반적인 HotSpot 실행에서는 인터프리터가 바이트코드를 실행하고, JIT 컴파일러가 자주 실행되는 메서드나 루프를 기계어로 컴파일해 재사용한다. 인터프리터가 매번 기계어 코드를 생성하는 것은 아니다.

이래서 한번만 실행되는 코드는 Interpreter 방식이 유리하며 JVM은 메소드가 얼마나 자주 수행되는 지를 체크하여 컴파일을 수행한다.

<div class="diagram" role="img" aria-label="인터프리터, 정적 컴파일, JIT 방식 비교">
{% include diagrams/live-study--jit.svg %}
</div>



### JVM 구성 요소

JVM은 ClassLoader, Execution Engine, RuntimeData Areas로 구성된다.

- ClassLoader 란

JVM 내로 클래스 파일을 load하고 link를 통해 배치를 수행하는 모듈로 Runtime 시에 동적으로 클래스를 로드한다.

자바는 동적코드, 컴파일 타임이 아니라 런타임에 참조한다.

즉 ,클래스를 처음으로 참조할 때 해당 클래스를 load하고 link한다.

- Execution Engine 란

class loader를 통해 배치된 클래스를 실행시킨다.

클래스 파일(바이트 코드)은 비교적 인간이 보기 쉬운 형태이기 때문에 기계가 실행할 수 있는 형태로 변경시키는데 이때, JIT와 Interpreter 두가지 방식을 사용한다.

- Garbage Collector

동적으로 할당된 메모리 중 사용되지 않은 메모리를 반환하다.

실행 시점은 JVM 구현과 사용 중인 가비지 컬렉터에 따라 달라진다.

- Runtime Data Area

Excution Engine에게 해석된 프로그램은 Runtime Data Area에 배치되어 돌아간다. 아래에서는 Runtime Data Area의 네 영역을 정리한다.

1. Method Area : 클래스별 상수 풀, 필드·메서드 정보와 메서드·생성자의 코드를 저장하며 모든 쓰레드가 공유한다. new로 만든 인스턴스는 Heap에 저장된다. Method Area의 메모리 관리 정책은 JVM 구현에 따라 달라진다.
2. Heap : 클래스 인스턴스와 배열을 할당하는 공간으로 Garbage Collector의 대상이다. 모든 쓰레드가 공유하며, JVM 명세는 내부 배치나 수거 알고리즘을 지정하지 않는다.
3. JVM Stacks : 호출스택이라 불리며 메소드가 실행 시 필요한 공간을 제공, 매개변수나 지역변수 등의 임시데이터를 저장한다. 메소드가 끝나면 메모리공간은 반환된다. 쓰레드마다 1개 씩 갖는다.
4. PC Registers : 쓰레드마다 하나씩 가지며, 현재 실행 중인 JVM 명령의 주소를 기록한다. native 메서드를 실행 중이면 값은 정의되지 않는다. 피연산자는 각 프레임의 operand stack에서 다룬다.

<div class="diagram" role="img" aria-label="Runtime Data Area 네 영역의 공유 여부와 GC 대상 여부">
{% include diagrams/live-study--runtime-data-area.svg %}
</div>

### JDK와 JRE의 차이

- JDK

  자바 개발을 위해 필요한 도구, JRE에서 제공하는 실행 환경뿐만 아니라 자바 개발에 필요한 여러가지 명령어 그리고 컴파일러를 포함했다.  

- JRE

  Java Runtime Environment 의 약자로 자바 실행환경이다. JRE는 자바 프로그램을 동작시킬 때 필요한 라이브러리 파일, java 명령, 및 기타 인프라를 포함하여 컴파일된 Java 프로그램을 실행하는데 필요한 모든 패키지

<div class="diagram" role="img" aria-label="JDK, JRE, JVM 의 포함 관계">
{% include diagrams/live-study--jdk-jre.svg %}
</div>

### 연재 목록

1. 자바 라이브 스터디 1편 · JVM, 자바 코드 실행 과정 (이 글)
2. [자바 라이브 스터디 2편 · primitive 타입, 변수, 배열](/Java/Live-Study/2023-01-06-live-study2.html)
3. [자바 라이브 스터디 3편 · 자바 연산자 사용법과 우선순위](/Java/Live-Study/2023-01-06-live-study3.html)
4. [자바 라이브 스터디 4편 · 자바 switch문과 반복문 사용법](/Java/Live-Study/2023-01-06-live-study4.html)
5. [자바 라이브 스터디 5편 · 자바의 Class](/Java/Live-Study/2023-01-06-live-study5.html)
6. [자바 라이브 스터디 6편 · 자바의 상속](/Java/Live-Study/2023-01-06-live-study6.html)
7. [자바 라이브 스터디 7편 · 자바의 패키지](/Java/Live-Study/2023-01-06-live-study7.html)
8. [자바 라이브 스터디 8편 · 자바의 인터페이스](/Java/Live-Study/2023-01-06-live-study8.html)
9. [자바 라이브 스터디 9편 · 자바의 예외 처리](/Java/Live-Study/2023-01-06-live-study9.html)
10. [자바 라이브 스터디 10편 · 자바의 애노테이션](/Java/Live-Study/2023-01-06-live-study12.html)
