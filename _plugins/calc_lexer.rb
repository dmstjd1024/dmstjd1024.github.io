# 글의 계산식을 색으로 나눠 보여준다. 글에서는 ```calc 펜스로 쓴다.
#
#   제강 0.5(회) × 2,500(1회에 쓰는 양) × 80%(강철 몫) = 1,000 kWh
#
# 숫자, 비율(%), 한글이 든 괄호 설명, = 뒤의 결과를 나눈다. 색은 _sass/syntax.scss 에 있다.
# 자체 검사: bundle exec ruby _plugins/calc_lexer.rb
require "rouge"

class CalcLexer < Rouge::RegexLexer
  title "Calc"
  desc "글에 쓰는 계산식"
  tag "calc"

  NUM = /\d+(?:,\d{3})*(?:\.\d+)?/

  state :root do
    rule %r/^\S[^=\n]*(?=\n[ ])/, Generic::Heading            # 들여쓴 식을 거느린 제목 줄
    rule %r/\((?=[^()\n]*[가-힣])[^()\n]*\)/, Comment          # 괄호 설명
    # = 바로 뒤의 수라도 식이 이어지면(S = 300 + …) 결과가 아니다
    rule %r/(=)(\s*)(#{NUM}%?)(?![\d,.]*\d|[A-Za-z]|\s*[×÷+−])/ do
      groups Operator, Text, Generic::Strong
    end
    rule %r/\d+차/, Text                                      # "1차 재료" 의 1 은 식의 숫자가 아니다
    rule %r/#{NUM}%/, Name::Constant
    rule NUM, Num
    rule %r/[×÷+−=→]/, Operator
    rule %r/[^\d×÷+−=→(\n]+|./, Text
    rule %r/\n/, Text
  end
end

if __FILE__ == $PROGRAM_NAME
  kinds = ->(s) { CalcLexer.new.lex(s).map { |t, v| [t.shortname, v] } }
  line = "제강 0.5(회) × 80%(강철 몫) = 1,000 kWh\n"
  got = kinds.(line)
  raise "글자가 달라졌다" unless got.map(&:last).join == line
  [["m", "0.5"], ["c", "(회)"], ["no", "80%"], ["gs", "1,000"]].each { |x| raise x.inspect unless got.include?(x) }
  raise "식을 결과로 봤다" if kinds.("S = 300 + 0.1 × E\n").any? { |t, _| t == "gs" }
  raise "제목 줄" unless kinds.("CO₂\n  발전 1 = 1\n").first == ["gh", "CO₂"]
  puts "ok"
end
