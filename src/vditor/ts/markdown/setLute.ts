export const setLute = (options: ILuteOptions) => {
    const lute: Lute = Lute.New();
    // 글담: Typora 처럼 공백 4칸 들여쓰기는 코드블록으로 보지 않는다. (코드블록은 ``` 로만)
    lute.SetIndentCodeBlock(false);
    lute.PutEmojis(options.emojis);
    lute.SetEmojiSite(options.emojiSite);
    lute.SetHeadingAnchor(options.headingAnchor);
    // 글담: '$40.0\,\text{mg/L}$' 처럼 숫자로 시작하는 인라인 수식도 수식으로 본다.
    lute.SetInlineMathAllowDigitAfterOpenMarker(true);
    // 글담: Typora 처럼 취소선은 '~~' 두 개로만. ('1~12장·부록 A~C' 의 '~' 를 취소선으로 보지 않는다)
    lute.SetGFMStrikethrough1(false);
    lute.SetAutoSpace(options.autoSpace);
    lute.SetCallout(options.callout);
    lute.SetToC(options.toc);
    lute.SetFootnotes(options.footnotes);
    lute.SetFixTermTypo(options.fixTermTypo);
    lute.SetVditorCodeBlockPreview(options.codeBlockPreview);
    lute.SetVditorMathBlockPreview(options.mathBlockPreview);
    lute.SetSanitize(options.sanitize);
    lute.SetChineseParagraphBeginningSpace(options.paragraphBeginningSpace);
    lute.SetRenderListStyle(options.listStyle);
    lute.SetLinkBase(options.linkBase);
    lute.SetLinkPrefix(options.linkPrefix);
    lute.SetMark(options.mark);
    lute.SetGFMAutoLink(options.gfmAutoLink);
    if (options.lazyLoadImage) {
        lute.SetImageLazyLoading(options.lazyLoadImage);
    }
    lute.SetSup(options.sup);
    lute.SetSub(options.sub);
    return lute;
};
