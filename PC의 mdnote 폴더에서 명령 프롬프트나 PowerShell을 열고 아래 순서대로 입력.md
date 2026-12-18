PC의 mdnote 폴더에서 명령 프롬프트나 PowerShell을 열고 아래 순서대로 입력하세요.

```
git checkout main
git pull
git add -A
git commit -m "v0.6.4: 아이콘 변경"
git push
```

* **`git checkout main`:** main 브랜치에서 작업한다는 뜻이에요.
* **`git pull`:** 먼저 최신 코드를 받아요.
* **`git add -A`:** 바꾼 파일을 모두 담아요.
* **`git commit -m "..."`:** 설명을 붙여 저장해요.
* **`git push`:** GitHub에 올려요.

`git commit`에서 이름이나 이메일을 묻는 오류가 나면 처음 한 번만 아래처럼 설정하세요.

```
git config --global user.name "biggsman"
git config --global user.email "GitHub에 등록한 이메일"
```

버전 번호도 올리려면, 커밋하기 전에 `package.json`, `src-tauri\tauri.conf.json`, `src-tauri\Cargo.toml`의 version을 0.6.4로 바꾸세요.
